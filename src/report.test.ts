import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cell, type Report, render } from "./report.ts";
import { snapshot } from "./testing/snapshot.ts";

const ALARM_HISTORY = /Alarm history/u;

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
    const written = `# ${title}\n\n${body}`;
    assert.equal(written, snapshot("report.md", written));
  });

  it("adds WAF, alarms and the AS note when present", () => {
    const { title, body } = render({
      ...base,
      days: [
        { day: "2026-11-30", requests: 1, denied: 0, blocked: 5 },
        { day: "2026-12-01", requests: 1, denied: 0 },
      ],
      asnNote: "AS lookup unavailable: down",
      blockedByRule: [{ rule: "ALL", requests: 5 }],
      alarms: [{ alarm: "burst", timestamp: new Date("2026-12-01T00:00:00Z"), summary: "OK to ALARM" }],
    });
    const written = `# ${title}\n\n${body}`;
    assert.equal(written, snapshot("report-waf-alarms.md", written));
  });

  it("leaves out the alarm history when every day has records", () => {
    const { body } = render({ ...base, days: [{ day: "2026-11-30", requests: 1, denied: 0 }] });
    assert.doesNotMatch(body, ALARM_HISTORY);
  });
});
