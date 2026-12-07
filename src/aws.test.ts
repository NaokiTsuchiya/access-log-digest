import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DescribeAlarmHistoryCommandInput } from "@aws-sdk/client-cloudwatch";
import { alarmHistory, runInsightsQuery, secureParameter, sleep, wafBlockedRequests } from "./aws.ts";
import { fakeSender } from "./testing/fake-sender.ts";

const STATUS_FAILED = /status Failed/u;
const DID_NOT_FINISH = /did not finish/u;
const EMPTY = /is empty/u;

const start = new Date("2026-11-30T00:00:00Z");
const end = new Date("2026-12-07T00:00:00Z");
const query = { logGroupNames: ["/g"], queryString: "q", start, end };
const options = { wait: () => Promise.resolve(), pollMilliseconds: 1, timeLeft: () => 1000 };

function countdown(polls: number): () => number {
  let left = polls + 1;
  return () => {
    left -= 1;
    return left;
  };
}

describe("runInsightsQuery", () => {
  it("polls until the query completes", async () => {
    const logs = fakeSender({
      StartQueryCommand: [{ queryId: "q1" }],
      GetQueryResultsCommand: [
        { status: "Scheduled" },
        { status: "Running" },
        {
          status: "Complete",
          results: [
            [
              { field: "uri", value: "/" },
              { field: "requests", value: "3" },
            ],
            [{}],
          ],
        },
      ],
    });
    const rows = await runInsightsQuery(logs, query, options);
    assert.deepEqual(rows, [{ uri: "/", requests: "3" }, { "": "" }]);
    assert.deepEqual(logs.sent[0]?.input, {
      logGroupNames: ["/g"],
      queryString: "q",
      startTime: start.getTime() / 1000,
      endTime: end.getTime() / 1000 - 1,
    });
    assert.deepEqual(logs.sent[1]?.input, { queryId: "q1" });
  });

  it("treats an empty result as no rows", async () => {
    const logs = fakeSender({
      StartQueryCommand: [{ queryId: "q" }],
      GetQueryResultsCommand: [{ status: "Complete" }],
    });
    assert.deepEqual(await runInsightsQuery(logs, query, options), []);
  });

  it("fails on a failed query or a timeout", async () => {
    const failed = fakeSender({
      StartQueryCommand: [{ queryId: "q" }],
      GetQueryResultsCommand: [{ status: "Failed" }],
    });
    await assert.rejects(runInsightsQuery(failed, query, options), STATUS_FAILED);
    const slow = fakeSender({
      StartQueryCommand: [{ queryId: "q" }],
      GetQueryResultsCommand: () => ({ status: "Running" }),
      StopQueryCommand: () => ({ success: true }),
    });
    await assert.rejects(runInsightsQuery(slow, query, { ...options, timeLeft: countdown(3) }), DID_NOT_FINISH);
    assert.deepEqual(
      slow.sent.map((item) => item.name),
      ["StartQueryCommand", "GetQueryResultsCommand", "GetQueryResultsCommand", "StopQueryCommand"],
    );
  });

  it("still reports the timeout when stopping the query fails", async () => {
    const logs = fakeSender({
      StartQueryCommand: [{ queryId: "q" }],
      StopQueryCommand: () => {
        throw new Error("denied");
      },
    });
    await assert.rejects(runInsightsQuery(logs, query, { ...options, timeLeft: () => 0 }), DID_NOT_FINISH);
  });
});

describe("wafBlockedRequests", () => {
  const metric = (rule: string | undefined, region?: string) => ({
    Namespace: "AWS/WAFV2",
    MetricName: "BlockedRequests",
    Dimensions: [
      { Name: "WebACL", Value: "acl" },
      ...(rule ? [{ Name: "Rule", Value: rule }] : []),
      ...(region ? [{ Name: "Region", Value: region }] : []),
    ],
  });

  it("collects hourly sums per rule", async () => {
    const t1 = new Date("2026-12-01T00:00:00Z");
    const cloudwatch = fakeSender({
      ListMetricsCommand: [
        { Metrics: [metric("ALL"), metric("rate-limit")], NextToken: "n" },
        { Metrics: [metric("ALL", "us-west-2"), metric(undefined), { Dimensions: undefined }] },
      ],
      GetMetricDataCommand: [
        { MetricDataResults: [{ Id: "m0", Timestamps: [t1], Values: [4] }], NextToken: "n" },
        {
          MetricDataResults: [
            { Id: "m1", Timestamps: [t1, t1], Values: [2] },
            { Id: "zz", Timestamps: [t1], Values: [1] },
            {},
          ],
        },
      ],
    });
    const series = await wafBlockedRequests(cloudwatch, { name: "acl" }, start, end);
    assert.deepEqual(series, [
      { rule: "ALL", points: [{ timestamp: t1, value: 4 }] },
      {
        rule: "rate-limit",
        points: [
          { timestamp: t1, value: 2 },
          { timestamp: t1, value: 0 },
        ],
      },
    ]);
    assert.equal(cloudwatch.sent.filter((item) => item.name === "GetMetricDataCommand").length, 2);
  });

  it("keeps only the configured region and handles empty pages", async () => {
    const cloudwatch = fakeSender({
      ListMetricsCommand: [{ Metrics: [metric("ALL", "eu-west-1")] }],
      GetMetricDataCommand: [{}],
    });
    assert.deepEqual(await wafBlockedRequests(cloudwatch, { name: "acl", region: "eu-west-1" }, start, end), [
      { rule: "ALL", points: [] },
    ]);
    const empty = fakeSender({ ListMetricsCommand: [{}], GetMetricDataCommand: [{}] });
    assert.deepEqual(await wafBlockedRequests(empty, { name: "acl" }, start, end), []);
  });

  it("splits more than 500 metrics into several requests", async () => {
    const many = Array.from({ length: 501 }, (_, index) => metric(`r${index}`));
    const cloudwatch = fakeSender({ ListMetricsCommand: [{ Metrics: many }], GetMetricDataCommand: () => ({}) });
    const series = await wafBlockedRequests(cloudwatch, { name: "acl" }, start, end);
    assert.equal(series.length, 501);
    const calls = cloudwatch.sent.filter((item) => item.name === "GetMetricDataCommand");
    assert.deepEqual(
      calls.map((call) => (call.input["MetricDataQueries"] as unknown[]).length),
      [500, 1],
    );
  });
});

describe("alarmHistory", () => {
  it("lists state changes in time order", async () => {
    const pages: Record<string, unknown> = {
      "a:": {
        AlarmHistoryItems: [{ Timestamp: new Date("2026-12-02T00:00:00Z"), HistorySummary: "OK to ALARM" }],
        NextToken: "n",
      },
      "a:n": { AlarmHistoryItems: [{}] },
      "b:": {},
    };
    const cloudwatch = fakeSender({
      DescribeAlarmHistoryCommand: (input: DescribeAlarmHistoryCommandInput) =>
        pages[`${input.AlarmName ?? ""}:${input.NextToken ?? ""}`],
    });
    const events = await alarmHistory(cloudwatch, ["a", "b"], start, end);
    assert.deepEqual(events, [
      { alarm: "a", timestamp: start, summary: "" },
      { alarm: "a", timestamp: new Date("2026-12-02T00:00:00Z"), summary: "OK to ALARM" },
    ]);
  });
});

describe("secureParameter", () => {
  it("reads a decrypted value", async () => {
    const ssm = fakeSender({ GetParameterCommand: [{ Parameter: { Value: "token" } }, {}] });
    assert.equal(await secureParameter(ssm, "/t"), "token");
    assert.deepEqual(ssm.sent[0]?.input, { Name: "/t", WithDecryption: true });
    await assert.rejects(secureParameter(ssm, "/t"), EMPTY);
  });
});

describe("sleep", () => {
  it("resolves after the delay", async () => {
    const before = Date.now();
    await sleep(5);
    assert.ok(Date.now() - before >= 4);
  });
});
