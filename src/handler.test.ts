import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import process from "node:process";
import { describe, it, mock } from "node:test";
import { createHandler, type Dependencies, describeError, handler } from "./handler.ts";
import { fakeSender } from "./testing/fake-sender.ts";
import { snapshot } from "./testing/snapshot.ts";

const QUERY_FAILED = /status Failed/u;
const EMPTY_PARAMETER = /is empty/u;
const DID_NOT_FINISH = /did not finish/u;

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

describe("handler", () => {
  it("builds the digest and opens an issue", async () => {
    const log = mock.method(console, "log", () => undefined);
    const { deps, requests, cloudwatch } = dependencies({ extra: { WAF_WEB_ACL_NAME: "acl", ALARM_NAMES: "a" } });
    assert.deepEqual(await createHandler(deps)(), { issue: "https://github.com/o/r/issues/7" });
    assert.equal(requests[0]?.url, "https://example.com/asn.tsv");
    const [issue] = posted(requests);
    assert.equal(issue?.title, "Access log digest: 2026-12-02 – 2026-12-02");
    assert.deepEqual(issue?.labels, ["access-log"]);
    assert.deepEqual(
      cloudwatch.sent.map((item) => item.name),
      ["ListMetricsCommand", "DescribeAlarmHistoryCommand"],
    );
    assert.deepEqual(log.mock.calls[0]?.arguments, ['{"issue":"https://github.com/o/r/issues/7"}']);
    log.mock.restore();
  });

  it("skips WAF metrics when no web ACL is set and uses the Lambda time limit", async () => {
    mock.method(console, "log", () => undefined);
    const { deps, cloudwatch, logs } = dependencies({ queryStatus: "Running" });
    const context = { getRemainingTimeInMillis: () => 0 };
    await assert.rejects(createHandler(deps)(undefined, context), DID_NOT_FINISH);
    assert.deepEqual(cloudwatch.sent, []);
    assert.ok(logs.sent.some((item) => item.name === "StopQueryCommand"));
    mock.restoreAll();
  });
});

describe("handler failures", () => {
  it("opens a failure issue and rethrows", async () => {
    const log = mock.method(console, "log", () => undefined);
    const { deps, requests } = dependencies({ queryStatus: "Failed" });
    await assert.rejects(createHandler(deps)(), QUERY_FAILED);
    const [issue] = posted(requests);
    assert.equal(issue?.title, "Access log digest: failed for 2026-12-02 – 2026-12-02");
    const written = issue?.body ?? "";
    assert.equal(written, snapshot("failure.md", written));
    assert.deepEqual(JSON.parse(String(log.mock.calls[0]?.arguments[0])), {
      error: "Error: Logs Insights query ended with status Failed",
    });
    log.mock.restore();
  });

  it("logs when the failure cannot be reported either", async () => {
    const log = mock.method(console, "log", () => undefined);
    const { deps } = dependencies({ token: "" });
    await assert.rejects(createHandler(deps)(), EMPTY_PARAMETER);
    const logged = JSON.parse(String(log.mock.calls[0]?.arguments[0])) as { reportError: string };
    assert.match(logged.reportError, EMPTY_PARAMETER);
    log.mock.restore();
  });
});

describe("handler with a GitHub App", () => {
  it("exchanges the app key for an installation token", async () => {
    mock.method(console, "log", () => undefined);
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const { deps, requests } = dependencies({
      extra: { GITHUB_TOKEN_PARAMETER: "", GITHUB_APP_ID: "1", GITHUB_APP_PRIVATE_KEY_PARAMETER: "/k" },
      token: pem,
    });
    assert.deepEqual(await createHandler(deps)(), { issue: "https://github.com/o/r/issues/7" });
    assert.ok(requests.some((request) => request.url.endsWith("/app/installations/9/access_tokens")));
    const issueRequest = requests.find((request) => request.init?.method === "POST" && request.url.endsWith("/issues"));
    assert.equal(new Headers(issueRequest?.init?.headers).get("authorization"), "Bearer ghs_installation");
    mock.restoreAll();
  });
});

describe("handler wiring", () => {
  it("wires the real clients", async () => {
    mock.method(console, "log", () => undefined);
    const wait = mock.method(globalThis, "setTimeout", (callback: () => void) => callback());
    const fetch = mock.method(globalThis, "fetch", () => Promise.resolve(new Response("", { status: 500 })));
    const previous = { ...process.env };
    Object.assign(process.env, env, {
      AWS_REGION: "us-east-1",
      AWS_ACCESS_KEY_ID: "x",
      AWS_SECRET_ACCESS_KEY: "y",
      AWS_ENDPOINT_URL: "http://127.0.0.1:9",
      AWS_MAX_ATTEMPTS: "1",
    });
    await assert.rejects(handler());
    process.env = previous;
    wait.mock.restore();
    fetch.mock.restore();
    mock.restoreAll();
  });
});

describe("describeError", () => {
  it("hides account IDs and code fences and limits the length", () => {
    const error = new Error("arn:aws:iam::123456789012:role/x is not authorized ``` end");
    assert.equal(describeError(error), "Error: arn:aws:iam::<account id>:role/x is not authorized ''' end");
    assert.equal(describeError("x".repeat(3000)).length, 2000);
  });
});
