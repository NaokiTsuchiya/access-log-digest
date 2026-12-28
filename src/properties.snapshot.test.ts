import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { snapshot } from "./testing/snapshot.ts";

const SUFFIX = ".property.test.ts";
const CALL = /^\s*(?:describe|it)(?:\.\w+)?\(/u;
const SUBJECT = /^describe\("(?<name>.+) properties", /u;
const PROPERTY = /^ {2}it\("(?<name>.+)", /u;
const INTRO = `# Properties

What the property tests check with random input, taken from the test names in \`src/*${SUFFIX}\`. Don't edit this file: run \`npm run snapshot\` after changing a test, and review the diff.
`;

function listed(line: string): string {
  const subject = SUBJECT.exec(line)?.groups?.["name"];
  if (subject !== undefined) {
    return `\n## ${subject}\n\n`;
  }
  const property = PROPERTY.exec(line)?.groups?.["name"];
  if (property === undefined) {
    throw new Error(`The list of properties cannot hold this test, write its name on one line: ${line}`);
  }
  return `- ${property}\n`;
}

describe("property list", () => {
  it("lists every property test", () => {
    const written = readdirSync(import.meta.dirname)
      .filter((name) => name.endsWith(SUFFIX))
      .sort()
      .flatMap((name) => readFileSync(path.join(import.meta.dirname, name), "utf8").split("\n"))
      .filter((line) => CALL.test(line))
      .map(listed)
      .join("")
      .trimEnd();
    const list = `${INTRO}${written}`;
    assert.equal(list, snapshot("properties.md", list));
  });
});
