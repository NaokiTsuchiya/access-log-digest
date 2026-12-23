import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import { cell } from "./report.ts";

const LINE_BREAK = /[\r\n]/u;
// How GitHub (cmark-gfm) finds cell borders: a backslash and an ASCII punctuation character form one escaped pair,
// and any other pipe ends the cell.
const ESCAPED_PAIR_OR_PIPE = /\\[!-/:-@[-`{-~]|\|/gu;

function hasCellBorder(text: string): boolean {
  return [...text.matchAll(ESCAPED_PAIR_OR_PIPE)].some(([match]) => match === "|");
}

// Visitor-controlled text with the characters that could break out of a code span or a table cell.
const visitorText = fc.string({
  unit: fc.oneof(fc.constantFrom("`", "|", "\\", "\r", "\n", " ", "<", ">", "[", "]", "@", "*", "_"), fc.string()),
  maxLength: 400,
});

describe("cell properties", () => {
  it("writes text with nothing but spaces as a dash", async () => {
    await fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom(" ", "\t", "\n"), maxLength: 10 }), (text) => {
        assert.equal(cell(text), "-");
      }),
    );
  });

  it("writes any text as one code span on one line that cannot end the cell", async () => {
    await fc.assert(
      fc.property(visitorText, (text) => {
        fc.pre(text.trim() !== "");
        const written = cell(text);
        assert.ok(written.startsWith("`") && written.endsWith("`"));
        const inside = written.slice(1, -1);
        assert.ok(!inside.includes("`"));
        assert.ok(!LINE_BREAK.test(inside));
        assert.ok(!hasCellBorder(inside));
      }),
    );
  });

  it("cuts long text at 200 characters and marks the cut", async () => {
    await fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", "b", "c"), minLength: 1, maxLength: 400 }), (text) => {
        assert.equal(cell(text), `\`${text.length > 200 ? `${text.slice(0, 200)}…` : text}\``);
      }),
    );
  });
});
