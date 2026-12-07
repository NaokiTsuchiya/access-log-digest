import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import path from "node:path";
import process from "node:process";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { APP_ID, ISSUE_URL, REPOSITORY, startFakeServices } from "./fake-services.ts";

// Runs the bundle that a release publishes, with the real AWS SDK and fetch, against fake AWS and GitHub
// services on localhost. Only the GitHub origin is rewritten, since the bundle always calls api.github.com.
const BUNDLE = pathToFileURL(path.join(import.meta.dirname, "..", "dist", "index.mjs")).href;
const GITHUB_API = "https://api.github.com";
const TITLE = /^Access log digest: \d{4}-\d{2}-\d{2} – \d{4}-\d{2}-\d{2}$/u;

const AWS_CALLS = [
  "AmazonSSM.GetParameter",
  "Logs_20140328.StartQuery",
  "Logs_20140328.GetQueryResults",
  "GraniteServiceVersion20100801.ListMetrics",
  "GraniteServiceVersion20100801.GetMetricData",
  "GraniteServiceVersion20100801.DescribeAlarmHistory",
];

const ISSUE_LINES = [
  "**Total**: 40 requests from 5 addresses, 3 denied.",
  "| `198.51.100.0/24` | 30 | 4 | 3 | `AS64500 EXAMPLE-NET` | `JP` |",
  "| `2001:db8:0::/48` | 10 | 1 | 0 | `AS64501 DOC-V6` | `US` |",
  "| `/wp-login.php` | 6 | 2 |",
  "| `curl/8.0` | 12 | 2 |",
  "| `RateLimit` | 7 |",
  "`Alarm updated from OK to ALARM`",
];

type Handler = (event?: unknown, context?: { getRemainingTimeInMillis: () => number }) => Promise<{ issue: string }>;

function configure(origin: string): void {
  Object.assign(process.env, {
    AWS_ENDPOINT_URL: origin,
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: "AKIDE2E",
    AWS_SECRET_ACCESS_KEY: "e2e",
    LOG_GROUP_NAMES: "/aws/cloudfront/function/e2e",
    GITHUB_REPOSITORY: REPOSITORY,
    GITHUB_APP_ID: APP_ID,
    GITHUB_APP_PRIVATE_KEY_PARAMETER: "/digest/app-key",
    GITHUB_LABELS: "access-log",
    WAF_WEB_ACL_NAME: "blog",
    ALARM_NAMES: "burst",
    ASN_DATABASE_URL: `${origin}/asn.tsv.gz`,
  });
}

async function invoke(): Promise<{ issue: string }> {
  const { log } = console;
  console.log = () => undefined;
  try {
    const { handler } = (await import(BUNDLE)) as { handler: Handler };
    return await handler(undefined, { getRemainingTimeInMillis: () => 120_000 });
  } finally {
    console.log = log;
  }
}

describe("bundled handler", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const realFetch = globalThis.fetch;
  let services: Awaited<ReturnType<typeof startFakeServices>>;

  before(async () => {
    services = await startFakeServices({
      privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      publicKey,
    });
    globalThis.fetch = (input, init) => realFetch(String(input).replace(GITHUB_API, `${services.origin}/github`), init);
    configure(services.origin);
  });

  after(() => {
    globalThis.fetch = realFetch;
    services.server.close();
  });

  it("reads the logs, metrics and alarms and opens the issue as the GitHub App", async () => {
    assert.deepEqual(await invoke(), { issue: ISSUE_URL });
    const { recorded } = services;
    assert.equal(recorded.unsignedAws, 0);
    assert.deepEqual(new Set(recorded.awsTargets), new Set(AWS_CALLS));
    assert.equal(recorded.issues.length, 1);
    const [issue] = recorded.issues;
    assert.ok(issue);
    assert.match(issue.title, TITLE);
    assert.deepEqual(issue.labels, ["access-log"]);
    for (const line of ISSUE_LINES) {
      assert.ok(issue.body.includes(line), `the issue has ${line}\n\n${issue.body}`);
    }
  });
});
