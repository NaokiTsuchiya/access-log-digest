interface Mutant {
  readonly status: string;
}

interface Report {
  readonly files: Readonly<Record<string, { readonly mutants: readonly Mutant[] }>>;
}

interface Result {
  readonly file: string;
  readonly score: number;
  readonly floor: number | undefined;
}

const RUN_EVERYTHING = new Set([
  "package.json",
  "package-lock.json",
  "stryker.config.json",
  "tsconfig.json",
  "mutation-baseline.json",
]);
const RUN_EVERYTHING_UNDER = ["src/testing/", "src/snapshots/", "scripts/lib/mutation"];
const TEST_FILE = /^(?<name>.+?)(?:\.property|\.snapshot)?\.test\.ts$/u;
const DETECTED = new Set(["Killed", "Timeout"]);
const NOT_VALID = new Set(["CompileError", "RuntimeError", "Ignored"]);

function sourceOf(path: string): string {
  const name = TEST_FILE.exec(path)?.groups?.["name"];
  return name === undefined ? path : `${name}.ts`;
}

function score(mutants: readonly Mutant[]): number {
  const valid = mutants.filter((mutant) => !NOT_VALID.has(mutant.status));
  if (valid.length === 0) {
    return 100;
  }
  return (valid.filter((mutant) => DETECTED.has(mutant.status)).length / valid.length) * 100;
}

/**
 * The source files to mutate for the changed paths of a pull request, or "all" when a change can move the score of
 * any file. A changed test file stands for the source file of the same name.
 */
export function mutationTargets(changed: readonly string[], sources: readonly string[]): "all" | string[] {
  if (
    changed.some((path) => RUN_EVERYTHING.has(path) || RUN_EVERYTHING_UNDER.some((prefix) => path.startsWith(prefix)))
  ) {
    return "all";
  }
  const existing = new Set(sources);
  return [...new Set(changed.map(sourceOf))].filter((path) => existing.has(path)).sort();
}

/** The score of each mutated file against its floor in the baseline. A file without a floor fails. */
export function judge(report: Report, baseline: Readonly<Record<string, number>>): Result[] {
  return Object.entries(report.files)
    .map(([file, { mutants }]) => ({ file, floor: baseline[file], score: score(mutants) }))
    .sort((a, b) => a.file.localeCompare(b.file));
}

export function failed(result: Result): boolean {
  return result.floor === undefined || result.score < result.floor;
}
