import { readFileSync } from "node:fs";
import process from "node:process";
import { formatComment, parseLcov } from "./lib/coverage.ts";

const [lcovPath, commit = ""] = process.argv.slice(2);
if (lcovPath === undefined) {
  throw new Error("Usage: node scripts/coverage-comment.ts <lcov.info> [commit]");
}
process.stdout.write(formatComment(parseLcov(readFileSync(lcovPath, "utf8")), commit));
