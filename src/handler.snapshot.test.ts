import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { createHandler } from "./handler.ts";
import { dependencies, posted } from "./testing/handler-fixture.ts";
import { snapshot } from "./testing/snapshot.ts";

describe("failure issue snapshot", () => {
  it("writes the failure issue", async () => {
    mock.method(console, "log", () => undefined);
    const { deps, requests } = dependencies({ queryStatus: "Failed" });
    await assert.rejects(createHandler(deps)());
    const written = posted(requests)[0]?.body ?? "";
    assert.equal(written, snapshot("failure.md", written));
    mock.restoreAll();
  });
});
