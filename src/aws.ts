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
} from "@aws-sdk/client-cloudwatch-logs";
import { GetParameterCommand, type GetParameterCommandOutput } from "@aws-sdk/client-ssm";

export interface Sender {
  // biome-ignore lint/suspicious/noExplicitAny: SDK clients accept many command types
  send(command: any): Promise<any>;
}

export type Row = Record<string, string>;

export function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export interface QueryOptions {
  wait: (milliseconds: number) => Promise<void>;
  pollMilliseconds: number;
  maxPolls: number;
}

export async function runInsightsQuery(
  logs: Sender,
  logGroupNames: string[],
  queryString: string,
  start: Date,
  end: Date,
  options: QueryOptions,
): Promise<Row[]> {
  const { queryId } = (await logs.send(
    new StartQueryCommand({
      logGroupNames,
      queryString,
      startTime: Math.floor(start.getTime() / 1000),
      endTime: Math.floor(end.getTime() / 1000) - 1,
    }),
  )) as { queryId?: string };
  for (let poll = 0; poll < options.maxPolls; poll++) {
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
  throw new Error("Logs Insights query did not finish in time");
}

export interface MetricPoint {
  timestamp: Date;
  value: number;
}

export interface RuleSeries {
  rule: string;
  points: MetricPoint[];
}

function dimension(metric: Metric, name: string): string | undefined {
  return metric.Dimensions?.find((item) => item.Name === name)?.Value;
}

async function listBlockedMetrics(cloudwatch: Sender, webAcl: string, region: string | undefined): Promise<Metric[]> {
  const metrics: Metric[] = [];
  let NextToken: string | undefined;
  do {
    const output = (await cloudwatch.send(
      new ListMetricsCommand({
        Namespace: "AWS/WAFV2",
        MetricName: "BlockedRequests",
        Dimensions: [{ Name: "WebACL", Value: webAcl }],
        NextToken,
      }),
    )) as ListMetricsCommandOutput;
    metrics.push(...(output.Metrics ?? []));
    NextToken = output.NextToken;
  } while (NextToken);
  return metrics.filter((metric) => dimension(metric, "Region") === region && dimension(metric, "Rule") !== undefined);
}

export async function wafBlockedRequests(
  cloudwatch: Sender,
  webAcl: { name: string; region?: string },
  start: Date,
  end: Date,
): Promise<RuleSeries[]> {
  const metrics = await listBlockedMetrics(cloudwatch, webAcl.name, webAcl.region);
  const series = new Map<string, RuleSeries>();
  const ids = metrics.map((metric, index) => {
    const id = `m${index}`;
    series.set(id, { rule: dimension(metric, "Rule") as string, points: [] });
    return { Id: id, MetricStat: { Metric: metric, Period: 3600, Stat: "Sum" } };
  });
  for (let offset = 0; offset < ids.length; offset += 500) {
    let NextToken: string | undefined;
    do {
      const output = (await cloudwatch.send(
        new GetMetricDataCommand({
          MetricDataQueries: ids.slice(offset, offset + 500),
          StartTime: start,
          EndTime: end,
          ScanBy: "TimestampAscending",
          NextToken,
        }),
      )) as GetMetricDataCommandOutput;
      for (const result of output.MetricDataResults ?? []) {
        const target = series.get(result.Id ?? "");
        const values = result.Values ?? [];
        (result.Timestamps ?? []).forEach((timestamp, index) => {
          target?.points.push({ timestamp, value: values[index] ?? 0 });
        });
      }
      NextToken = output.NextToken;
    } while (NextToken);
  }
  return [...series.values()];
}

export interface AlarmEvent {
  alarm: string;
  timestamp: Date;
  summary: string;
}

export async function alarmHistory(
  cloudwatch: Sender,
  alarmNames: string[],
  start: Date,
  end: Date,
): Promise<AlarmEvent[]> {
  const events: AlarmEvent[] = [];
  for (const alarm of alarmNames) {
    let NextToken: string | undefined;
    do {
      const output = (await cloudwatch.send(
        new DescribeAlarmHistoryCommand({
          AlarmName: alarm,
          HistoryItemType: "StateUpdate",
          StartDate: start,
          EndDate: end,
          ScanBy: "TimestampAscending",
          NextToken,
        }),
      )) as DescribeAlarmHistoryCommandOutput;
      for (const item of output.AlarmHistoryItems ?? []) {
        events.push({ alarm, timestamp: item.Timestamp ?? start, summary: item.HistorySummary ?? "" });
      }
      NextToken = output.NextToken;
    } while (NextToken);
  }
  return events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
}

export async function secureParameter(ssm: Sender, name: string): Promise<string> {
  const output = (await ssm.send(
    new GetParameterCommand({ Name: name, WithDecryption: true }),
  )) as GetParameterCommandOutput;
  const value = output.Parameter?.Value;
  if (!value) {
    throw new Error(`SSM parameter ${name} is empty`);
  }
  return value;
}
