import { createVerify, type KeyObject } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

const APP_ID = "12345";
const INSTALLATION_ID = 9;
const INSTALLATION_TOKEN = "ghs_e2e";
const REPOSITORY = "owner/blog";
const ISSUE_URL = "https://github.com/owner/blog/issues/1";
const JSON_TYPE = "application/x-amz-json-1.1";

// The ASN table holds the networks the fake Logs Insights results name, gzipped like the real download.
const ASN_TABLE = gzipSync(
  [
    "198.51.100.0\t198.51.100.255\t64500\tJP\tEXAMPLE-NET",
    "2001:db8::\t2001:db8:ffff:ffff:ffff:ffff:ffff:ffff\t64501\tUS\tDOC-V6",
  ].join("\n"),
);

interface Recorded {
  awsTargets: string[];
  unsignedAws: number;
  issues: { title: string; body: string; labels: string[] }[];
  githubTokens: string[];
}

type Row = Record<string, string>;

function yesterdayAt(hour: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - 1);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
}

function insightsBin(date: Date): string {
  return date.toISOString().replace("T", " ").replace("Z", "");
}

const QUERY_ROWS: [string, () => Row[]][] = [
  ["by bin(1h)", () => [{ "bin(1h)": insightsBin(yesterdayAt(10)), requests: "40", denied: "3" }]],
  [
    "by network",
    () => [
      { network: "198.51.100", requests: "30", addresses: "4", denied: "3" },
      { network: "2001:db8::", requests: "10", addresses: "1", denied: "0" },
    ],
  ],
  ["filter uri like", () => [{ uri: "/wp-login.php", requests: "6", addresses: "2" }]],
  ["ispresent(referer)", () => [{ referer: "https://example.com/", requests: "2", addresses: "1" }]],
  ["by method", () => [{ method: "GET", requests: "40" }]],
  ["by ua", () => [{ ua: "curl/8.0", requests: "12", addresses: "2" }]],
  ["by uri", () => [{ uri: "/", requests: "20", addresses: "4" }]],
  ["count(denied) as denied", () => [{ requests: "40", addresses: "5", denied: "3" }]],
];

function insightsRows(queryString: string): { field: string; value: string }[][] {
  const rows = QUERY_ROWS.find(([marker]) => queryString.includes(marker))?.[1]() ?? [];
  return rows.map((row) => Object.entries(row).map(([field, value]) => ({ field, value })));
}

function epochSeconds(date: Date): number {
  return date.getTime() / 1000;
}

function listMetrics(): unknown {
  return {
    Metrics: [
      {
        Namespace: "AWS/WAFV2",
        MetricName: "BlockedRequests",
        Dimensions: [
          { Name: "WebACL", Value: "blog" },
          { Name: "Rule", Value: "RateLimit" },
        ],
      },
    ],
  };
}

function getMetricData(): unknown {
  return {
    MetricDataResults: [
      {
        Id: "m0",
        Label: "RateLimit",
        StatusCode: "Complete",
        Timestamps: [epochSeconds(yesterdayAt(10))],
        Values: [7],
      },
    ],
  };
}

function describeAlarmHistory(): unknown {
  return {
    AlarmHistoryItems: [
      {
        AlarmName: "burst",
        Timestamp: epochSeconds(yesterdayAt(11)),
        HistoryItemType: "StateUpdate",
        HistorySummary: "Alarm updated from OK to ALARM",
      },
    ],
  };
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function verifyJwt(token: string, publicKey: KeyObject): boolean {
  const [header, payload, signature] = token.split(".");
  if (!(header && payload && signature)) {
    return false;
  }
  const valid = createVerify("RSA-SHA256").update(`${header}.${payload}`).verify(publicKey, signature, "base64url");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { iss?: string; exp?: number };
  return valid && claims.iss === APP_ID && (claims.exp ?? 0) * 1000 > Date.now();
}

function send(response: ServerResponse, status: number, type: string, body: string | Buffer): void {
  response.writeHead(status, { "content-type": type }).end(body);
}

function sendJson(response: ServerResponse, status: number, body: unknown, type = "application/json"): void {
  send(response, status, type, JSON.stringify(body));
}

function awsJson(target: string, body: string, privateKeyPem: string): unknown {
  const input = JSON.parse(body) as { queryString?: string; queryId?: string };
  switch (target) {
    case "Logs_20140328.StartQuery":
      return { queryId: Buffer.from(input.queryString ?? "").toString("base64url") };
    case "Logs_20140328.GetQueryResults":
      return {
        status: "Complete",
        results: insightsRows(Buffer.from(input.queryId ?? "", "base64url").toString("utf8")),
      };
    case "AmazonSSM.GetParameter":
      return { Parameter: { Name: "/digest/app-key", Type: "SecureString", Value: privateKeyPem } };
    case "GraniteServiceVersion20100801.ListMetrics":
      return listMetrics();
    case "GraniteServiceVersion20100801.GetMetricData":
      return getMetricData();
    case "GraniteServiceVersion20100801.DescribeAlarmHistory":
      return describeAlarmHistory();
    default:
      throw new Error(`Unexpected AWS call ${target}`);
  }
}

interface GitHubRoute {
  method: string;
  path: string;
  auth: "jwt" | "installation";
  reply: (body: string, recorded: Recorded) => [number, unknown];
}

const GITHUB_ROUTES: GitHubRoute[] = [
  {
    method: "GET",
    path: `/repos/${REPOSITORY}/installation`,
    auth: "jwt",
    reply: () => [200, { id: INSTALLATION_ID }],
  },
  {
    method: "POST",
    path: `/app/installations/${INSTALLATION_ID}/access_tokens`,
    auth: "jwt",
    reply: () => [201, { token: INSTALLATION_TOKEN }],
  },
  { method: "GET", path: `/repos/${REPOSITORY}/issues`, auth: "installation", reply: () => [200, []] },
  {
    method: "POST",
    path: `/repos/${REPOSITORY}/issues`,
    auth: "installation",
    reply: (body, recorded) => {
      recorded.issues.push(JSON.parse(body) as Recorded["issues"][number]);
      // biome-ignore lint/style/useNamingConvention: GitHub API response key
      return [201, { html_url: ISSUE_URL }];
    },
  },
];

function github(request: IncomingMessage, body: string, recorded: Recorded, publicKey: KeyObject): [number, unknown] {
  const url = new URL(request.url ?? "/", "http://localhost");
  const route = GITHUB_ROUTES.find((item) => item.method === request.method && url.pathname === `/github${item.path}`);
  if (!route) {
    return [404, { message: "Not Found" }];
  }
  const token = (request.headers.authorization ?? "").replace("Bearer ", "");
  recorded.githubTokens.push(token);
  const authorized = route.auth === "jwt" ? verifyJwt(token, publicKey) : token === INSTALLATION_TOKEN;
  return authorized ? route.reply(body, recorded) : [401, { message: "Bad credentials" }];
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  recorded: Recorded,
  keys: { privateKeyPem: string; publicKey: KeyObject },
): Promise<void> {
  const body = await readBody(request);
  if (request.url === "/asn.tsv.gz") {
    send(response, 200, "application/gzip", ASN_TABLE);
    return;
  }
  if (request.url?.startsWith("/github/")) {
    const [status, reply] = github(request, body, recorded, keys.publicKey);
    sendJson(response, status, reply);
    return;
  }
  if (!request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")) {
    recorded.unsignedAws += 1;
  }
  const target = String(request.headers["x-amz-target"]);
  recorded.awsTargets.push(target);
  const type = target.startsWith("GraniteServiceVersion20100801.") ? "application/x-amz-json-1.0" : JSON_TYPE;
  sendJson(response, 200, awsJson(target, body, keys.privateKeyPem), type);
}

async function startFakeServices(keys: {
  privateKeyPem: string;
  publicKey: KeyObject;
}): Promise<{ server: Server; origin: string; recorded: Recorded }> {
  const recorded: Recorded = { awsTargets: [], unsignedAws: 0, issues: [], githubTokens: [] };
  const server = createServer((request, response) => {
    handle(request, response, recorded, keys).catch((error: unknown) => {
      send(response, 500, "text/plain", String(error));
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  return { server, origin: `http://127.0.0.1:${port}`, recorded };
}

export { APP_ID, ISSUE_URL, REPOSITORY, startFakeServices };
