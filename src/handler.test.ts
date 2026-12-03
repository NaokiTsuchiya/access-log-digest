import assert from "node:assert/strict";
import process from "node:process";
import { describe, it, mock } from "node:test";
import { createHandler, handler } from "./handler.ts";
import { fakeSender } from "./testing/fake-sender.ts";

const env = {
  LOG_GROUP_NAMES: "/g",
  GITHUB_REPOSITORY: "o/r",
  GITHUB_TOKEN_PARAMETER: "/t",
  GITHUB_LABELS: "access-log",
  ASN_DATABASE_URL: "https://example.com/asn.tsv",
  PERIOD_DAYS: "1",
};

function dependencies(extra: Record<string, string> = {}) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  const logs = fakeSender({
    StartQueryCommand: () => ({ queryId: "q" }),
    GetQueryResultsCommand: () => ({ status: "Complete", results: [] }),
  });
  const cloudwatch = fakeSender({
    ListMetricsCommand: () => ({}),
    DescribeAlarmHistoryCommand: () => ({}),
  });
  const ssm = fakeSender({ GetParameterCommand: () => ({ Parameter: { Value: "token" } }) });
  return {
    requests,
    cloudwatch,
    deps: () => ({
      env: { ...env, ...extra },
      logs,
      cloudwatch,
      ssm,
      fetch: (url: string, init?: RequestInit) => {
        requests.push({ url, init });
        return Promise.resolve(
          url.endsWith("asn.tsv")
            ? new Response("192.0.2.0\t192.0.2.255\t64500\tUS\tDOC")
            : // biome-ignore lint/style/useNamingConvention: GitHub API response key
              Response.json({ html_url: "https://github.com/o/r/issues/7" }),
        );
      },
      now: () => new Date("2026-12-03T00:00:00Z"),
      wait: () => Promise.resolve(),
    }),
  };
}

describe("handler", () => {
  it("builds the digest and opens an issue", async () => {
    const log = mock.method(console, "log", () => undefined);
    const { deps, requests, cloudwatch } = dependencies({ WAF_WEB_ACL_NAME: "acl", ALARM_NAMES: "a" });
    assert.deepEqual(await createHandler(deps)(), { issue: "https://github.com/o/r/issues/7" });
    assert.deepEqual(
      requests.map((request) => request.url),
      ["https://example.com/asn.tsv", "https://api.github.com/repos/o/r/issues"],
    );
    const issue = JSON.parse(String(requests[1]?.init?.body)) as { title: string; labels: string[] };
    assert.equal(issue.title, "Access log digest: 2026-12-02 – 2026-12-02");
    assert.deepEqual(issue.labels, ["access-log"]);
    assert.deepEqual(
      cloudwatch.sent.map((item) => item.name),
      ["ListMetricsCommand", "DescribeAlarmHistoryCommand"],
    );
    assert.deepEqual(log.mock.calls[0]?.arguments, ['{"issue":"https://github.com/o/r/issues/7"}']);
    log.mock.restore();
  });

  it("skips WAF metrics when no web ACL is set", async () => {
    mock.method(console, "log", () => undefined);
    const { deps, cloudwatch } = dependencies();
    await createHandler(deps)();
    assert.deepEqual(cloudwatch.sent, []);
    mock.restoreAll();
  });

  it("wires the real clients", async () => {
    const wait = mock.method(globalThis, "setTimeout", (callback: () => void) => callback());
    const fetch = mock.method(globalThis, "fetch", async () => new Response("", { status: 500 }));
    const previous = { ...process.env };
    Object.assign(process.env, env, {
      AWS_REGION: "us-east-1",
      AWS_ACCESS_KEY_ID: "x",
      AWS_SECRET_ACCESS_KEY: "y",
      AWS_ENDPOINT_URL: "http://127.0.0.1:9",
    });
    await assert.rejects(handler());
    process.env = previous;
    wait.mock.restore();
    fetch.mock.restore();
  });
});
