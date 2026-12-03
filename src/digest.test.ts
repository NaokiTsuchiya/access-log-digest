import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAsnDatabase } from "./asn.ts";
import type { Row } from "./aws.ts";
import { loadConfig } from "./config.ts";
import { buildReport, type Sources } from "./digest.ts";
import type { Period } from "./period.ts";

const config = loadConfig({
  LOG_GROUP_NAMES: "/g",
  GITHUB_REPOSITORY: "o/r",
  GITHUB_TOKEN_PARAMETER: "/t",
  PERIOD_DAYS: "2",
  TIME_ZONE: "Asia/Tokyo",
});
const now = new Date("2026-12-03T03:00:00Z");

function answer(queryString: string): Row[] {
  if (queryString.includes("count(denied) as denied by bin(1h)")) {
    return [
      { "bin(1h)": "2026-11-30 15:00:00.000", requests: "3", denied: "1" },
      { "bin(1h)": "2026-12-01 14:00:00.000", requests: "2", denied: "0" },
      { "bin(1h)": "2026-12-01 15:00:00.000", requests: "9" },
      { "bin(1h)": "2026-11-29 00:00:00.000", requests: "100" },
    ];
  }
  if (queryString.includes("by network")) {
    return [
      { network: "192.0.2", requests: "4", addresses: "2", denied: "1" },
      { network: "2001:db8:1", requests: "1", addresses: "1" },
      { network: "unknown", requests: "x", addresses: "1" },
      { requests: "1" },
    ];
  }
  if (queryString.endsWith("count(denied) as denied")) {
    return [{ requests: "5", addresses: "3", denied: "1" }];
  }
  if (queryString.includes("by method")) {
    return [{ method: "GET", requests: "5" }];
  }
  return [];
}

function sources(overrides: Partial<Sources> = {}): Sources & { periods: Period[] } {
  const periods: Period[] = [];
  return {
    periods,
    query: async (queryString, period) => {
      periods.push(period);
      return answer(queryString);
    },
    blocked: async () => undefined,
    alarms: async () => [],
    asn: async () => parseAsnDatabase("192.0.2.0\t192.0.2.255\t64500\tUS\tDOC-NET"),
    ...overrides,
  };
}

describe("buildReport", () => {
  it("summarizes days in the configured time zone and looks up sources", async () => {
    const input = sources();
    const report = await buildReport(config, now, input);
    assert.equal(input.periods.length, 8);
    assert.equal(report.firstDay, "2026-12-01");
    assert.equal(report.lastDay, "2026-12-02");
    assert.deepEqual(report.totals, { requests: 5, addresses: 3, denied: 1 });
    assert.deepEqual(report.days, [
      { day: "2026-12-01", requests: 5, denied: 1 },
      { day: "2026-12-02", requests: 9, denied: 0 },
    ]);
    assert.deepEqual(report.sources, [
      {
        network: "192.0.2.0/24",
        requests: 4,
        addresses: 2,
        denied: 1,
        asn: "AS64500 DOC-NET",
        country: "US",
      },
      { network: "2001:db8:1::/48", requests: 1, addresses: 1, denied: 0 },
      { network: "unknown", requests: 0, addresses: 1, denied: 0 },
      { network: "", requests: 1, addresses: 0, denied: 0 },
    ]);
    assert.deepEqual(report.methods, [{ method: "GET", requests: "5" }]);
    assert.equal(report.asnNote, undefined);
    assert.equal(report.blockedByRule, undefined);
  });

  it("adds WAF counts and survives a failed AS download", async () => {
    const t = (iso: string) => new Date(iso);
    const report = await buildReport(
      config,
      now,
      sources({
        query: async () => [],
        blocked: async () => [
          {
            rule: "ALL",
            points: [
              { timestamp: t("2026-12-01T00:00:00Z"), value: 2 },
              { timestamp: t("2026-11-01T00:00:00Z"), value: 50 },
            ],
          },
          { rule: "b-rule", points: [{ timestamp: t("2026-12-01T00:00:00Z"), value: 2 }] },
          { rule: "a-rule", points: [{ timestamp: t("2026-12-01T00:00:00Z"), value: 2 }] },
        ],
        asn: async () => {
          throw new Error("offline");
        },
      }),
    );
    assert.deepEqual(report.totals, { requests: 0, addresses: 0, denied: 0 });
    assert.deepEqual(
      report.days.map((day) => day.blocked),
      [2, 0],
    );
    assert.deepEqual(report.blockedByRule, [
      { rule: "ALL", requests: 52 },
      { rule: "a-rule", requests: 2 },
      { rule: "b-rule", requests: 2 },
    ]);
    assert.equal(report.asnNote, "AS lookup unavailable: offline");
  });

  it("handles a WAF without an ALL series and non-Error failures", async () => {
    const report = await buildReport(
      config,
      now,
      sources({
        blocked: async () => [],
        asn: () => Promise.reject("down"),
      }),
    );
    assert.deepEqual(
      report.days.map((day) => day.blocked),
      [0, 0],
    );
    assert.deepEqual(report.blockedByRule, []);
    assert.equal(report.asnNote, "AS lookup unavailable: down");
  });
});
