import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const DIRECTORY = path.join(import.meta.dirname, "..", "snapshots");

// Returns the stored snapshot to compare with, after writing `actual` there when UPDATE_SNAPSHOTS is set
// (`npm run snapshot`). The text is stored as it is, so that a Markdown snapshot renders on GitHub and its
// diff reads like the issue.
function snapshot(name: string, actual: string): string {
  const file = path.join(DIRECTORY, name);
  if (process.env["UPDATE_SNAPSHOTS"] === "1") {
    mkdirSync(DIRECTORY, { recursive: true });
    writeFileSync(file, `${actual}\n`);
  }
  if (!existsSync(file)) {
    throw new Error(`Missing snapshot ${name}. Run npm run snapshot and review the new file.`);
  }
  return readFileSync(file, "utf8").slice(0, -1);
}

export { snapshot };
