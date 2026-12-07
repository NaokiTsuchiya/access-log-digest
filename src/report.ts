import type { AlarmEvent, Row } from "./aws.ts";

const MAX_CELL_LENGTH = 200;
// GitHub reads "\\" in a table row as an escaped backslash before it looks for cell borders, so the backslashes
// in front of a pipe are doubled before the pipe is escaped. Otherwise "\|" from a visitor would end the cell.
const PIPE_WITH_BACKSLASHES = /(?<backslashes>\\*)\|/gu;

function cell(value: string | number | undefined): string {
  const full = String(value ?? "").trim();
  const text = full.length > MAX_CELL_LENGTH ? `${full.slice(0, MAX_CELL_LENGTH)}…` : full;
  if (text === "") {
    return "-";
  }
  return `\`${text
    .replace(/`/gu, "'")
    .replace(PIPE_WITH_BACKSLASHES, "$<backslashes>$<backslashes>\\|")
    .replace(/[\r\n]+/gu, " ")}\``;
}

function table(headers: string[], rows: (string | number | undefined)[][], raw: number[] = []): string {
  if (rows.length === 0) {
    return "_none_";
  }
  const line = (values: string[]) => `| ${values.join(" | ")} |`;
  return [
    line(headers),
    line(headers.map(() => "---")),
    ...rows.map((row) => line(row.map((value, index) => (raw.includes(index) ? String(value ?? "") : cell(value))))),
  ].join("\n");
}

function ranked(rows: Row[], key: string, label: string): string {
  return table(
    [label, "requests", "addresses"],
    rows.map((row) => [row[key], row["requests"], row["addresses"]]),
    [1, 2],
  );
}

function dayRows(report: Report): string {
  const withBlocked = report.days.some((day) => day.blocked !== undefined);
  const headers = ["day", "requests", "denied", ...(withBlocked ? ["WAF blocked"] : [])];
  const rows = report.days.map((day) => [
    day.day,
    day.requests,
    day.denied,
    ...(withBlocked ? [day.blocked ?? 0] : []),
  ]);
  return table(headers, rows, [1, 2, 3]);
}

const LOOKUP_QUERY = [
  "```",
  'filter @message like \'"ip":"192.0.2.\'',
  '| parse @message /"ip":"(?<ip>[^"]*)"/',
  "| stats count(*) as requests by ip",
  "| sort requests desc",
  "```",
].join("\n");

function summary(report: Report, silent: string[]): string[] {
  return [
    `Period: ${report.firstDay} – ${report.lastDay} (${report.timeZone}). Log groups: ${report.logGroupNames.map((name) => cell(name)).join(", ")}.`,
    "Addresses are grouped by IPv4 /24 or IPv6 /48. Country and AS come from the network's announcement, not from the visitor's location.",
    `**Total**: ${report.totals.requests} requests from ${report.totals.addresses} addresses, ${report.totals.denied} denied.`,
    ...(silent.length > 0
      ? [
          `**Days without any record**: ${silent.join(", ")}. Either nothing reached the function or logging was turned off; check the alarm history below.`,
        ]
      : []),
  ];
}

function sourceSection(report: Report): string[] {
  return [
    "## Top sources",
    ...(report.asnNote ? [`_${report.asnNote}_`] : []),
    table(
      ["network", "requests", "addresses", "denied", "AS", "country"],
      report.sources.map((source) => [
        source.network,
        source.requests,
        source.addresses,
        source.denied,
        source.asn,
        source.country,
      ]),
      [1, 2, 3],
    ),
  ];
}

function requestSections(report: Report): string[] {
  return [
    "## Scan-like paths",
    ranked(report.scans, "uri", "path"),
    "## Top paths",
    ranked(report.paths, "uri", "path"),
    "## User agents",
    ranked(report.agents, "ua", "user agent"),
    "## Referers",
    ranked(report.referers, "referer", "referer"),
    "## Methods",
    table(
      ["method", "requests"],
      report.methods.map((row) => [row["method"], row["requests"]]),
      [1],
    ),
  ];
}

function wafSection(report: Report): string[] {
  if (!report.blockedByRule) {
    return [];
  }
  return [
    "## WAF blocked requests by rule",
    table(
      ["rule", "requests"],
      report.blockedByRule.map((item) => [item.rule, item.requests]),
      [1],
    ),
  ];
}

function alarmSection(report: Report, silent: string[]): string[] {
  if (report.alarms.length === 0 && silent.length === 0) {
    return [];
  }
  return [
    "## Alarm history",
    table(
      ["time (UTC)", "alarm", "change"],
      report.alarms.map((event) => [event.timestamp.toISOString(), event.alarm, event.summary]),
    ),
  ];
}

function render(report: Report): { title: string; body: string } {
  const silent = report.days.filter((day) => day.requests === 0).map((day) => day.day);
  const sections = [
    ...summary(report, silent),
    "## Requests per day",
    dayRows(report),
    ...sourceSection(report),
    ...requestSections(report),
    ...wafSection(report),
    ...alarmSection(report, silent),
    "## Finding the addresses behind a network",
    "Run this in CloudWatch Logs Insights on the same log groups, replacing the prefix (for `192.0.2.0/24`, use `192.0.2.`):",
    LOOKUP_QUERY,
  ];
  return { title: `${report.title}: ${report.firstDay} – ${report.lastDay}`, body: sections.join("\n\n") };
}

export interface DaySummary {
  day: string;
  requests: number;
  denied: number;
  blocked?: number;
}

export interface SourceSummary {
  network: string;
  requests: number;
  addresses: number;
  denied: number;
  asn?: string;
  country?: string;
}

export interface Report {
  title: string;
  logGroupNames: string[];
  firstDay: string;
  lastDay: string;
  timeZone: string;
  totals: { requests: number; addresses: number; denied: number };
  days: DaySummary[];
  sources: SourceSummary[];
  asnNote?: string;
  scans: Row[];
  paths: Row[];
  agents: Row[];
  referers: Row[];
  methods: Row[];
  blockedByRule?: { rule: string; requests: number }[];
  alarms: AlarmEvent[];
}

export { cell, render };
