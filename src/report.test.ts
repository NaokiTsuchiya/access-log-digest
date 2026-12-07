import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cell, type Report, render } from "./report.ts";

const WAF_TABLE = /## WAF blocked requests by rule\n\n\| rule \| requests \|\n\| --- \| --- \|\n\| `ALL` \| 5 \|/u;

const TOTAL_REQUESTS_FROM = /\*\*Total\*\*: 12 requests from 3 addresses, 2 denied\./u;
const DAYS_WITHOUT_ANY = /\*\*Days without any record\*\*: 2026-12-01\./u;
const DAY_ROW = /\| `2026-11-30` \| 12 \| 2 \|/u;
const DOC_NET = /\| `192\.0\.2\.0\/24` \| 10 \| 2 \| 2 \| `AS64500 DOC-NET` \| `US` \|/u;
const UNKNOWN = /\| `unknown` \| 2 \| 1 \| 0 \| - \| - \|/u;
const REFERERS_NONE = /## Referers\n\n_none_/u;
const ALARM_HISTORY_NONE = /## Alarm history\n\n_none_/u;
const WAF_BLOCKED = /WAF blocked/u;
const DAY_REQUESTS_DENIED = /\| day \| requests \| denied \| WAF blocked \|/u;
const DAY_ROW_WITH_BLOCKED = /\| `2026-12-01` \| 1 \| 0 \| 0 \|/u;
const LOOKUP_UNAVAILABLE_DOWN = /_AS lookup unavailable: down_/u;
const BURST_ALARM = /\| `2026-12-01T00:00:00\.000Z` \| `burst` \| `OK to ALARM` \|/u;
const DAYS_WITHOUT_ANY_2 = /Days without any record/u;
const ALARM_HISTORY = /Alarm history/u;
const ENV = /\| `\/\.env` \| {2}\| {2}\|/u;

const base: Report = {
  title: "blog dev",
  logGroupNames: ["/aws/cloudfront/function/example"],
  firstDay: "2026-11-30",
  lastDay: "2026-12-06",
  timeZone: "Asia/Tokyo",
  totals: { requests: 12, addresses: 3, denied: 2 },
  days: [
    { day: "2026-11-30", requests: 12, denied: 2 },
    { day: "2026-12-01", requests: 0, denied: 0 },
  ],
  sources: [
    { network: "192.0.2.0/24", requests: 10, addresses: 2, denied: 2, asn: "AS64500 DOC-NET", country: "US" },
    { network: "unknown", requests: 2, addresses: 1, denied: 0 },
  ],
  scans: [{ uri: "/wp-login.php", requests: "4", addresses: "1" }, { uri: "/.env" }],
  paths: [{ uri: "/", requests: "8", addresses: "3" }],
  agents: [{ requests: "1", addresses: "1" }],
  referers: [],
  methods: [{ method: "GET", requests: "12" }],
  alarms: [],
};

describe("cell", () => {
  it("keeps visitor text inert", () => {
    assert.equal(cell("a|b`c\r\nd"), "`a\\|b'c d`");
    assert.equal(cell(" "), "-");
    assert.equal(cell(undefined), "-");
    assert.equal(cell(3), "`3`");
    assert.equal(cell("x".repeat(201)), `\`${"x".repeat(200)}…\``);
  });
});

describe("render", () => {
  it("writes every section", () => {
    const { title, body } = render(base);
    assert.equal(title, "blog dev: 2026-11-30 – 2026-12-06");
    assert.match(body, TOTAL_REQUESTS_FROM);
    assert.match(body, DAYS_WITHOUT_ANY);
    assert.match(body, DAY_ROW);
    assert.match(body, DOC_NET);
    assert.match(body, UNKNOWN);
    assert.match(body, REFERERS_NONE);
    assert.match(body, ALARM_HISTORY_NONE);
    assert.doesNotMatch(body, WAF_BLOCKED);
  });

  it("adds WAF, alarms and the AS note when present", () => {
    const { body } = render({
      ...base,
      days: [
        { day: "2026-11-30", requests: 1, denied: 0, blocked: 5 },
        { day: "2026-12-01", requests: 1, denied: 0 },
      ],
      asnNote: "AS lookup unavailable: down",
      blockedByRule: [{ rule: "ALL", requests: 5 }],
      alarms: [{ alarm: "burst", timestamp: new Date("2026-12-01T00:00:00Z"), summary: "OK to ALARM" }],
    });
    assert.match(body, DAY_REQUESTS_DENIED);
    assert.match(body, DAY_ROW_WITH_BLOCKED);
    assert.match(body, LOOKUP_UNAVAILABLE_DOWN);
    assert.match(body, WAF_TABLE);
    assert.match(body, BURST_ALARM);
    assert.doesNotMatch(body, DAYS_WITHOUT_ANY_2);
  });

  it("leaves out the alarm history when every day has records", () => {
    const { body } = render({ ...base, days: [{ day: "2026-11-30", requests: 1, denied: 0 }] });
    assert.doesNotMatch(body, ALARM_HISTORY);
    assert.match(body, ENV);
  });
});
