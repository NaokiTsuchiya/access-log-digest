import { globSync, readFileSync } from "node:fs";
import process from "node:process";
import { failed, judge, mutationTargets } from "./lib/mutation.ts";

const [command, ...args] = process.argv.slice(2);

if (command === "targets") {
  const changed = readFileSync(0, "utf8").split("\n").filter(Boolean);
  const sources = globSync("src/**/*.ts").filter(
    (path) => !(path.endsWith(".test.ts") || path.startsWith("src/testing/")),
  );
  const targets = mutationTargets(changed, sources);
  process.stdout.write(`mutate=${targets === "all" ? "all" : targets.join(",") || "none"}\n`);
} else if (command === "check") {
  const [reportPath = "reports/mutation/mutation.json", baselinePath = "mutation-baseline.json"] = args;
  const results = judge(JSON.parse(readFileSync(reportPath, "utf8")), JSON.parse(readFileSync(baselinePath, "utf8")));
  for (const result of results) {
    const floor = result.floor === undefined ? `no floor in ${baselinePath}` : `floor ${result.floor}`;
    process.stdout.write(`${failed(result) ? "FAIL" : "ok  "} ${result.file} ${result.score.toFixed(2)} (${floor})\n`);
  }
  process.exitCode = results.some(failed) ? 1 : 0;
} else {
  throw new Error("Usage: node scripts/mutation.ts targets < changed-files | check [report] [baseline]");
}
