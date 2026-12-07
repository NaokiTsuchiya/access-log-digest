import assert from "node:assert/strict";
import { test as it } from "node:test";
import { formatComment, MARKER, parseLcov } from "./coverage.ts";

const ROUNDED_DOWN = /99\.9% \(1999\/2000\)/u;

const LCOV = `TN:
SF:src/a.ts
FN:1,a
FNDA:1,a
FNF:1
FNH:1
DA:1,1
DA:2,0
DA:3,0
DA:4,1
DA:6,0
BRDA:2,0,0,0
BRF:4
BRH:3
LH:2
LF:5
end_of_record
SF:src/b.ts
FNF:0
FNH:0
BRF:0
BRH:0
LH:3
LF:3
end_of_record
`;

it("reads the totals and the uncovered lines of each file", () => {
  assert.deepEqual(parseLcov(LCOV), [
    {
      branches: { found: 4, hit: 3 },
      file: "src/a.ts",
      functions: { found: 1, hit: 1 },
      lines: { found: 5, hit: 2 },
      uncoveredLines: [2, 3, 6],
    },
    {
      branches: { found: 0, hit: 0 },
      file: "src/b.ts",
      functions: { found: 0, hit: 0 },
      lines: { found: 3, hit: 3 },
      uncoveredLines: [],
    },
  ]);
});

it("formats a table with the totals, rounding down so that 99.95% is not shown as 100%", () => {
  assert.equal(
    formatComment(parseLcov(LCOV), "abc1234"),
    [
      MARKER,
      "## Coverage",
      "",
      "From the example tests (`npm test`) at abc1234.",
      "",
      "| File | Lines | Branches | Functions | Uncovered lines |",
      "| --- | ---: | ---: | ---: | --- |",
      "| `src/a.ts` | 40.0% (2/5) | 75.0% (3/4) | 100.0% (1/1) | 2-3, 6 |",
      "| `src/b.ts` | 100.0% (3/3) | - | - |  |",
      "| **All files** | **62.5% (5/8)** | **75.0% (3/4)** | **100.0% (1/1)** | |",
      "",
    ].join("\n"),
  );
  const file = { branches: { found: 0, hit: 0 }, file: "c.ts", functions: { found: 0, hit: 0 }, uncoveredLines: [1] };
  assert.match(formatComment([{ ...file, lines: { found: 2000, hit: 1999 } }], ""), ROUNDED_DOWN);
});
