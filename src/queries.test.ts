import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQueries, regexLiteral } from "./queries.ts";

const FILTER_MESSAGE_LIKE = /^filter @message like/u;
const FIELDS_DISPLAY = /by ip\b|fields ip\s*$|display/u;
const COMPRESSED_V6 = /coalesce\(v4, v6, v6two, v6one, v6none, "unknown"\) as network/u;
const NETWORK_SORT_REQUESTS = /by network\n\| sort requests desc\n\| limit 10$/u;
const FILTER_URI_LIKE = /filter uri like \/wp-\//u;
const BIN = /by bin\(1h\)$/u;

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
    assert.match(queries.sources, NETWORK_SORT_REQUESTS);
    assert.match(queries.sources, COMPRESSED_V6);
    assert.match(queries.scans, FILTER_URI_LIKE);
    assert.match(queries.hourly, BIN);
  });
});
