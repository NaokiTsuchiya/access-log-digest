import type { Dependencies } from "../handler.ts";
import { fakeSender } from "./fake-sender.ts";

const env = {
  LOG_GROUP_NAMES: "/g",
  GITHUB_REPOSITORY: "o/r",
  GITHUB_TOKEN_PARAMETER: "/t",
  GITHUB_LABELS: "access-log",
  ASN_DATABASE_URL: "https://example.com/asn.tsv",
  PERIOD_DAYS: "1",
};

const FIXED_RESPONSES: [string, () => Response][] = [
  ["asn.tsv", () => new Response("192.0.2.0\t192.0.2.255\t64500\tUS\tDOC")],
  ["/installation", () => Response.json({ id: 9 })],
  ["/access_tokens", () => Response.json({ token: "ghs_installation" })],
];

interface Options {
  extra?: Record<string, string>;
  queryStatus?: string;
  token?: string;
  createStatus?: number;
}

function dependencies({ extra = {}, queryStatus = "Complete", token = "token", createStatus = 201 }: Options = {}) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const logs = fakeSender({
    StartQueryCommand: () => ({ queryId: "q" }),
    GetQueryResultsCommand: () => ({ status: queryStatus, results: [] }),
  });
  const cloudwatch = fakeSender({
    ListMetricsCommand: () => ({}),
    DescribeAlarmHistoryCommand: () => ({}),
  });
  const ssm = fakeSender({ GetParameterCommand: () => ({ Parameter: { Value: token } }) });
  const deps = (): Dependencies => ({
    env: { ...env, ...extra },
    logs,
    cloudwatch,
    ssm,
    fetch: (url: string, init?: RequestInit) => {
      requests.push({ url, init });
      const fixed = FIXED_RESPONSES.find(([suffix]) => url.endsWith(suffix));
      if (fixed) {
        return Promise.resolve(fixed[1]());
      }
      if (init?.method === "POST") {
        return Promise.resolve(
          createStatus < 300
            ? // biome-ignore lint/style/useNamingConvention: GitHub API response key
              Response.json({ html_url: "https://github.com/o/r/issues/7" }, { status: createStatus })
            : new Response("no", { status: createStatus }),
        );
      }
      return Promise.resolve(Response.json([]));
    },
    now: () => new Date("2026-12-03T00:00:00Z"),
    wait: () => Promise.resolve(),
    timeLimit: () => 300_000,
  });
  return { requests, cloudwatch, logs, deps };
}

function posted(requests: { url: string; init: RequestInit | undefined }[]) {
  return requests
    .filter((request) => request.init?.method === "POST")
    .map((request) => JSON.parse(String(request.init?.body)) as { title: string; body: string; labels: string[] });
}

export { dependencies, env, posted };
