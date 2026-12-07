import type { AsnDatabase } from "./asn.ts";

import type { AlarmEvent, Row, RuleSeries } from "./aws.ts";

import type { Config } from "./config.ts";

import { networkFromPrefix } from "./ip.ts";
import { mapLimit } from "./limit.ts";
import { localDate, type Period, previousDays } from "./period.ts";
import { buildQueries, type Queries } from "./queries.ts";
import type { DaySummary, Report, SourceSummary } from "./report.ts";

function count(row: Row | undefined, key: string): number {
  const value = Number(row?.[key] ?? 0);
  return Number.isFinite(value) ? value : 0;
}

// Logs Insights prints bin() timestamps in UTC as "YYYY-MM-DD HH:mm:ss.SSS".
function parseBin(text: string): Date {
  return new Date(`${text.replace(" ", "T")}Z`);
}

function summarizeDays(
  period: Period,
  timeZone: string,
  hourly: Row[],
  blocked: RuleSeries[] | undefined,
): DaySummary[] {
  const days = new Map<string, DaySummary>(period.days.map((day) => [day, { day, requests: 0, denied: 0 }]));
  for (const row of hourly) {
    const day = days.get(localDate(parseBin(row["bin(1h)"] ?? ""), timeZone));
    if (day) {
      day.requests += count(row, "requests");
      day.denied += count(row, "denied");
    }
  }
  if (blocked) {
    for (const day of days.values()) {
      day.blocked = 0;
    }
    for (const point of blocked.find((series) => series.rule === "ALL")?.points ?? []) {
      const day = days.get(localDate(point.timestamp, timeZone));
      if (day) {
        day.blocked = (day.blocked as number) + point.value;
      }
    }
  }
  return [...days.values()];
}

function summarizeSources(rows: Row[], asn: AsnDatabase | undefined): SourceSummary[] {
  const networks = rows.map((row) => networkFromPrefix(row["network"] ?? ""));
  const known = networks.filter((network) => network !== undefined);
  const records = new Map(
    (asn?.lookupAll(known.map((network) => network.address)) ?? []).map((record, index) => [
      known[index]?.cidr,
      record,
    ]),
  );
  return rows.map((row, index) => {
    const prefix = row["network"] ?? "";
    const network = networks[index];
    const summary: SourceSummary = {
      network: network?.cidr ?? prefix,
      requests: count(row, "requests"),
      addresses: count(row, "addresses"),
      denied: count(row, "denied"),
    };
    const record = network && records.get(network.cidr);
    if (record) {
      summary.asn = `AS${record.asn} ${record.description}`;
      summary.country = record.country;
    }
    return summary;
  });
}

// Logs Insights allows a limited number of concurrent queries per account, shared with other users.
const QUERY_CONCURRENCY = 3;

async function runAll(queries: Queries, period: Period, sources: Sources): Promise<Record<keyof Queries, Row[]>> {
  const entries = await mapLimit(Object.entries(queries), QUERY_CONCURRENCY, async ([name, queryString]) => [
    name,
    await sources.query(queryString, period),
  ]);
  return Object.fromEntries(entries) as Record<keyof Queries, Row[]>;
}

async function buildReport(config: Config, now: Date, sources: Sources): Promise<Report> {
  const period = previousDays(now, config.days, config.timeZone);
  const [results, blocked, alarms, asn] = await Promise.all([
    runAll(buildQueries(config.top, config.scanPattern), period, sources),
    sources.blocked(period),
    sources.alarms(period),
    sources.asn().then(
      (loaded) => ({ database: loaded }),
      (error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }),
    ),
  ]);
  const database = "database" in asn ? asn.database : undefined;
  const report: Report = {
    title: config.title,
    logGroupNames: config.logGroupNames,
    firstDay: period.days[0] as string,
    lastDay: period.days.at(-1) as string,
    timeZone: config.timeZone,
    totals: {
      requests: count(results.totals[0], "requests"),
      addresses: count(results.totals[0], "addresses"),
      denied: count(results.totals[0], "denied"),
    },
    days: summarizeDays(period, config.timeZone, results.hourly, blocked),
    sources: summarizeSources(results.sources, database),
    scans: results.scans,
    paths: results.paths,
    agents: results.agents,
    referers: results.referers,
    methods: results.methods,
    alarms,
  };
  if ("error" in asn) {
    report.asnNote = `AS lookup unavailable: ${asn.error}`;
  }
  if (blocked) {
    report.blockedByRule = blocked
      .map((series) => ({ rule: series.rule, requests: series.points.reduce((sum, point) => sum + point.value, 0) }))
      .sort((a, b) => b.requests - a.requests || a.rule.localeCompare(b.rule));
  }
  return report;
}

export interface Sources {
  query: (queryString: string, period: Period) => Promise<Row[]>;
  blocked: (period: Period) => Promise<RuleSeries[] | undefined>;
  alarms: (period: Period) => Promise<AlarmEvent[]>;
  asn: () => Promise<AsnDatabase>;
}

export { buildReport };
