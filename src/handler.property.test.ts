import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { describeError } from "./handler.ts";

const ACCOUNT_ID = /\b\d{12}\b/u;

const message = fc.string({
  unit: fc.oneof(fc.constantFrom("`", "0", "1", "9", " ", ":", "\n"), fc.string({ maxLength: 1 })),
  maxLength: 3000,
});

describe("describeError properties", () => {
  it("never shows a 12-digit account ID or a code fence, and stays short", async () => {
    await fc.assert(
      fc.property(message, fc.boolean(), (text, asError) => {
        const described = describeError(asError ? new Error(text) : text);
        assert.ok(!ACCOUNT_ID.test(described));
        assert.ok(!described.includes("```"));
        assert.ok(described.length <= 2000);
      }),
    );
  });
});
