import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQueries, regexLiteral } from "./queries.ts";

describe("queries", () => {
  it("escapes slashes in the scan pattern", () => {
    assert.equal(regexLiteral("(?i)/admin|a\\/b"), "/(?i)\\/admin|a\\/b/");
  });

  it("never selects the raw address", () => {
    const queries = buildQueries(10, "wp-");
    for (const query of Object.values(queries)) {
      assert.match(query, /^filter @message like/);
      assert.doesNotMatch(query, /by ip\b|fields ip\s*$|display/);
    }
    assert.match(queries.sources, /by network\n\| sort requests desc\n\| limit 10$/);
    assert.match(queries.scans, /filter uri like \/wp-\//);
    assert.match(queries.hourly, /by bin\(1h\)$/);
  });
});
