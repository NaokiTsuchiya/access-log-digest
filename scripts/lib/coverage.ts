interface Count {
  readonly hit: number;
  readonly found: number;
}

const TOTALS = {
  BRF: "branchesFound",
  BRH: "branchesHit",
  FNF: "functionsFound",
  FNH: "functionsHit",
  LF: "linesFound",
  LH: "linesHit",
} as const;

type Totals = Record<(typeof TOTALS)[keyof typeof TOTALS], number>;

function percent(count: Count): string {
  if (count.found === 0) {
    return "-";
  }
  return `${(Math.floor((count.hit / count.found) * 1000) / 10).toFixed(1)}% (${count.hit}/${count.found})`;
}

function ranges(lines: readonly number[]): string {
  const spans: [number, number][] = [];
  for (const line of [...lines].sort((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last !== undefined && line === last[1] + 1) {
      last[1] = line;
    } else {
      spans.push([line, line]);
    }
  }
  return spans.map(([start, end]) => (start === end ? String(start) : `${start}-${end}`)).join(", ");
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function splitOnce(text: string, separator: string): [string, string] {
  const index = text.indexOf(separator);
  return index === -1 ? [text, ""] : [text.slice(0, index), text.slice(index + separator.length)];
}

function emptyTotals(): Totals {
  return { branchesFound: 0, branchesHit: 0, functionsFound: 0, functionsHit: 0, linesFound: 0, linesHit: 0 };
}

export const MARKER = "<!-- coverage -->";

export interface FileCoverage {
  readonly file: string;
  readonly lines: Count;
  readonly branches: Count;
  readonly functions: Count;
  readonly uncoveredLines: readonly number[];
}

export function parseLcov(text: string): FileCoverage[] {
  const files: FileCoverage[] = [];
  let file = "";
  let totals = emptyTotals();
  let uncoveredLines: number[] = [];
  for (const line of text.split("\n")) {
    const [key = "", value = ""] = splitOnce(line.trim(), ":");
    if (key === "SF") {
      file = value;
      totals = emptyTotals();
      uncoveredLines = [];
    } else if (key === "DA") {
      const [lineNumber = "", count = ""] = value.split(",");
      if (Number(count) === 0) {
        uncoveredLines.push(Number(lineNumber));
      }
    } else if (Object.hasOwn(TOTALS, key)) {
      totals[TOTALS[key as keyof typeof TOTALS]] = Number(value);
    } else if (key === "end_of_record") {
      files.push({
        branches: { found: totals.branchesFound, hit: totals.branchesHit },
        file,
        functions: { found: totals.functionsFound, hit: totals.functionsHit },
        lines: { found: totals.linesFound, hit: totals.linesHit },
        uncoveredLines,
      });
    }
  }
  return files;
}

export function formatComment(files: readonly FileCoverage[], commit: string): string {
  const rows = files.map(
    (file) =>
      `| \`${file.file}\` | ${percent(file.lines)} | ${percent(file.branches)} | ${percent(file.functions)} | ${ranges(file.uncoveredLines)} |`,
  );
  const total = (pick: (file: FileCoverage) => Count): Count => ({
    found: sum(files.map((file) => pick(file).found)),
    hit: sum(files.map((file) => pick(file).hit)),
  });
  return [
    MARKER,
    "## Coverage",
    "",
    `From the example tests (\`npm test\`) at ${commit}.`,
    "",
    "| File | Lines | Branches | Functions | Uncovered lines |",
    "| --- | ---: | ---: | ---: | --- |",
    ...rows,
    `| **All files** | **${percent(total((file) => file.lines))}** | **${percent(total((file) => file.branches))}** | **${percent(total((file) => file.functions))}** | |`,
    "",
  ].join("\n");
}
