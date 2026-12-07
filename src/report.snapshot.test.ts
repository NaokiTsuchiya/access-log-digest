import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { render } from "./report.ts";
import { base } from "./testing/report-fixture.ts";
import { snapshot } from "./testing/snapshot.ts";

describe("report snapshots", () => {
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
});
