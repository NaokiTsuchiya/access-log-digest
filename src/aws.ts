import {
  DescribeAlarmHistoryCommand,
  type DescribeAlarmHistoryCommandOutput,
  GetMetricDataCommand,
  type GetMetricDataCommandOutput,
  ListMetricsCommand,
  type ListMetricsCommandOutput,
  type Metric,
} from "@aws-sdk/client-cloudwatch";

import {
  GetQueryResultsCommand,
  type GetQueryResultsCommandOutput,
  StartQueryCommand,
  StopQueryCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import { GetParameterCommand, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

// biome-ignore lint/style/useNamingConvention: AWS SDK pagination key
async function paginate<Page extends { NextToken?: string | undefined }>(
  fetchPage: (nextToken: string | undefined) => Promise<Page>,
): Promise<Page[]> {
  const pages: Page[] = [];
  let nextToken: string | undefined;
  do {
    // biome-ignore lint/performance/noAwaitInLoops: each page needs the previous page's token
    const page = await fetchPage(nextToken);
    pages.push(page);
    nextToken = page.NextToken;
  } while (nextToken);
  return pages;
}

async function waitForQuery(logs: Sender, queryId: string | undefined, options: QueryOptions): Promise<Row[]> {
  while (options.timeLeft() > options.pollMilliseconds) {
    // biome-ignore lint/performance/noAwaitInLoops: polls one query until it finishes
    await options.wait(options.pollMilliseconds);
    const output = (await logs.send(new GetQueryResultsCommand({ queryId }))) as GetQueryResultsCommandOutput;
    if (output.status === "Complete") {
      return (output.results ?? []).map((fields) =>
        Object.fromEntries(fields.map((field) => [field.field ?? "", field.value ?? ""])),
      );
    }
    if (output.status !== "Running" && output.status !== "Scheduled") {
      throw new Error(`Logs Insights query ended with status ${output.status}`);
    }
  }
  await logs.send(new StopQueryCommand({ queryId })).catch(() => undefined);
  throw new Error("Logs Insights query did not finish in time");
}

async function runInsightsQuery(logs: Sender, query: InsightsQuery, options: QueryOptions): Promise<Row[]> {
  const { queryId } = (await logs.send(
    new StartQueryCommand({
      logGroupNames: query.logGroupNames,
      queryString: query.queryString,
      startTime: Math.floor(query.start.getTime() / 1000),
      endTime: Math.floor(query.end.getTime() / 1000) - 1,
    }),
  )) as { queryId?: string };
  return await waitForQuery(logs, queryId, options);
}

function dimension(metric: Metric, name: string): string | undefined {
  return metric.Dimensions?.find((item) => item.Name === name)?.Value;
}

async function listBlockedMetrics(cloudwatch: Sender, webAcl: string, region: string | undefined): Promise<Metric[]> {
  const pages = await paginate(
    async (nextToken) =>
      (await cloudwatch.send(
        new ListMetricsCommand({
          Namespace: "AWS/WAFV2",
          MetricName: "BlockedRequests",
          Dimensions: [{ Name: "WebACL", Value: webAcl }],
          NextToken: nextToken,
        }),
      )) as ListMetricsCommandOutput,
  );
  return pages
    .flatMap((page) => page.Metrics ?? [])
    .filter((metric) => dimension(metric, "Region") === region && dimension(metric, "Rule") !== undefined);
}

const METRICS_PER_REQUEST = 500;

async function wafBlockedRequests(
  cloudwatch: Sender,
  webAcl: { name: string; region?: string },
  start: Date,
  end: Date,
): Promise<RuleSeries[]> {
  const metrics = await listBlockedMetrics(cloudwatch, webAcl.name, webAcl.region);
  const series = new Map<string, RuleSeries>();
  const queries = metrics.map((metric, index) => {
    const id = `m${index}`;
    series.set(id, { rule: dimension(metric, "Rule") as string, points: [] });
    return { Id: id, MetricStat: { Metric: metric, Period: 3600, Stat: "Sum" } };
  });
  const batches = Array.from({ length: Math.ceil(queries.length / METRICS_PER_REQUEST) }, (_, index) =>
    queries.slice(index * METRICS_PER_REQUEST, (index + 1) * METRICS_PER_REQUEST),
  );
  const pages = await Promise.all(
    batches.map((batch) =>
      paginate(
        async (nextToken) =>
          (await cloudwatch.send(
            new GetMetricDataCommand({
              MetricDataQueries: batch,
              StartTime: start,
              EndTime: end,
              ScanBy: "TimestampAscending",
              NextToken: nextToken,
            }),
          )) as GetMetricDataCommandOutput,
      ),
    ),
  );
  for (const result of pages.flat().flatMap((page) => page.MetricDataResults ?? [])) {
    const target = series.get(result.Id ?? "");
    const values = result.Values ?? [];
    for (const [index, timestamp] of (result.Timestamps ?? []).entries()) {
      target?.points.push({ timestamp, value: values[index] ?? 0 });
    }
  }
  return [...series.values()];
}

async function alarmHistory(cloudwatch: Sender, alarmNames: string[], start: Date, end: Date): Promise<AlarmEvent[]> {
  const perAlarm = await Promise.all(
    alarmNames.map(async (alarm) => {
      const pages = await paginate(
        async (nextToken) =>
          (await cloudwatch.send(
            new DescribeAlarmHistoryCommand({
              AlarmName: alarm,
              HistoryItemType: "StateUpdate",
              StartDate: start,
              EndDate: end,
              ScanBy: "TimestampAscending",
              NextToken: nextToken,
            }),
          )) as DescribeAlarmHistoryCommandOutput,
      );
      return pages
        .flatMap((page) => page.AlarmHistoryItems ?? [])
        .map((item) => ({ alarm, timestamp: item.Timestamp ?? start, summary: item.HistorySummary ?? "" }));
    }),
  );
  return perAlarm.flat().sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
}

async function secureParameter(ssm: Sender, name: string): Promise<string> {
  const { Parameter: parameter } = (await ssm.send(
    new GetParameterCommand({ Name: name, WithDecryption: true }),
  )) as GetParameterCommandOutput;
  const value = parameter?.Value;
  if (!value) {
    throw new Error(`SSM parameter ${name} is empty`);
  }
  return value;
}

export interface Sender {
  // biome-ignore lint/suspicious/noExplicitAny: SDK clients accept many command types
  send: (command: any) => Promise<any>;
}

export type Row = Record<string, string>;

export interface QueryOptions {
  wait: (milliseconds: number) => Promise<void>;
  pollMilliseconds: number;
  timeLeft: () => number;
}

export interface InsightsQuery {
  logGroupNames: string[];
  queryString: string;
  start: Date;
  end: Date;
}

export interface MetricPoint {
  timestamp: Date;
  value: number;
}

export interface RuleSeries {
  rule: string;
  points: MetricPoint[];
}

export interface AlarmEvent {
  alarm: string;
  timestamp: Date;
  summary: string;
}

export { alarmHistory, runInsightsQuery, secureParameter, sleep, wafBlockedRequests };
