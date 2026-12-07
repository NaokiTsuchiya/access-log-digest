import assert from "node:assert/strict";
import { test as it } from "node:test";
import { failed, judge, mutationTargets } from "./mutation.ts";

const SOURCES = ["src/asn.ts", "src/ip.ts", "src/report.ts"];

it("mutates the changed source files and the sources of changed tests", () => {
  assert.deepEqual(
    mutationTargets(
      ["src/ip.ts", "src/asn.test.ts", "src/report.property.test.ts", "src/report.snapshot.test.ts", "README.md"],
      SOURCES,
    ),
    ["src/asn.ts", "src/ip.ts", "src/report.ts"],
  );
});

it("mutates nothing when no source or test changed, or only removed files", () => {
  assert.deepEqual(mutationTargets([".github/workflows/ci.yml", "src/gone.ts", "src/gone.test.ts"], SOURCES), []);
});

it("mutates everything when the setup, the shared test helpers or the snapshots change", () => {
  for (const path of [
    "package-lock.json",
    "stryker.config.json",
    "mutation-baseline.json",
    "src/testing/report-fixture.ts",
    "src/snapshots/report.md",
    "scripts/lib/mutation.ts",
  ]) {
    assert.equal(mutationTargets(["src/ip.ts", path], SOURCES), "all", path);
  }
});

it("scores detected mutants over valid ones and compares them with the floors", () => {
  const results = judge(
    {
      files: {
        "src/a.ts": {
          mutants: [{ status: "Killed" }, { status: "Timeout" }, { status: "Survived" }, { status: "CompileError" }],
        },
        "src/b.ts": { mutants: [{ status: "Killed" }, { status: "NoCoverage" }] },
        "src/c.ts": { mutants: [{ status: "Ignored" }] },
        "src/new.ts": { mutants: [{ status: "Killed" }] },
      },
    },
    { "src/a.ts": 60, "src/b.ts": 60, "src/c.ts": 100 },
  );
  assert.deepEqual(
    results.map((result) => [result.file, Math.round(result.score), result.floor, failed(result)]),
    [
      ["src/a.ts", 67, 60, false],
      ["src/b.ts", 50, 60, true],
      ["src/c.ts", 100, 100, false],
      ["src/new.ts", 100, undefined, true],
    ],
  );
});
