import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQueries, regexLiteral } from "./queries.ts";
import { snapshot } from "./testing/snapshot.ts";

const FILTER_MESSAGE_LIKE = /^filter @message like/u;
const FIELDS_DISPLAY = /by ip\b|fields ip\s*$|display/u;

describe("queries", () => {
  it("escapes slashes in the scan pattern", () => {
    assert.equal(regexLiteral("(?i)/admin|a\\/b"), "/(?i)\\/admin|a\\/b/");
  });

  it("never selects the raw address", () => {
    const queries = buildQueries(10, "wp-");
    for (const query of Object.values(queries)) {
      assert.match(query, FILTER_MESSAGE_LIKE);
      assert.doesNotMatch(query, FIELDS_DISPLAY);
    }
  });

  it("writes the queries the digest runs", () => {
    const queries = Object.entries(buildQueries(15, "(?i)(wp-|/admin)"));
    const written = queries.map(([name, query]) => `-- ${name}\n${query}`).join("\n\n");
    assert.equal(written, snapshot("queries.txt", written));
  });
});
