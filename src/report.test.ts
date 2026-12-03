import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cell, type Report, render } from "./report.ts";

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
  });
});

describe("render", () => {
  it("writes every section", () => {
    const { title, body } = render(base);
    assert.equal(title, "blog dev: 2026-11-30 – 2026-12-06");
    assert.match(body, /\*\*Total\*\*: 12 requests from 3 addresses, 2 denied\./);
    assert.match(body, /\*\*Days without any record\*\*: 2026-12-01\./);
    assert.match(body, /\| `2026-11-30` \| 12 \| 2 \|/);
    assert.match(body, /\| `192\.0\.2\.0\/24` \| 10 \| 2 \| 2 \| `AS64500 DOC-NET` \| `US` \|/);
    assert.match(body, /\| `unknown` \| 2 \| 1 \| 0 \| - \| - \|/);
    assert.match(body, /## Referers\n\n_none_/);
    assert.match(body, /## Alarm history\n\n_none_/);
    assert.doesNotMatch(body, /WAF blocked/);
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
    assert.match(body, /\| day \| requests \| denied \| WAF blocked \|/);
    assert.match(body, /\| `2026-12-01` \| 1 \| 0 \| 0 \|/);
    assert.match(body, /_AS lookup unavailable: down_/);
    assert.match(body, /## WAF blocked requests by rule\n\n\| rule \| requests \|\n\| --- \| --- \|\n\| `ALL` \| 5 \|/);
    assert.match(body, /\| `2026-12-01T00:00:00\.000Z` \| `burst` \| `OK to ALARM` \|/);
    assert.doesNotMatch(body, /Days without any record/);
  });

  it("leaves out the alarm history when every day has records", () => {
    const { body } = render({ ...base, days: [{ day: "2026-11-30", requests: 1, denied: 0 }] });
    assert.doesNotMatch(body, /Alarm history/);
    assert.match(body, /\| `\/\.env` \| {2}\| {2}\|/);
  });
});
