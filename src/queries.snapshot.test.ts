import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQueries } from "./queries.ts";
import { snapshot } from "./testing/snapshot.ts";

describe("query snapshots", () => {
  it("writes the queries the digest runs", () => {
    const queries = Object.entries(buildQueries(15, "(?i)(wp-|/admin)"));
    const written = queries.map(([name, query]) => `-- ${name}\n${query}`).join("\n\n");
    assert.equal(written, snapshot("queries.txt", written));
  });
});
