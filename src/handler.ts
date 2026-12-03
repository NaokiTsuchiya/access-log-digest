import process from "node:process";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { SSMClient } from "@aws-sdk/client-ssm";
import { parseAsnDatabase } from "./asn.ts";
import { alarmHistory, runInsightsQuery, type Sender, secureParameter, sleep, wafBlockedRequests } from "./aws.ts";
import { loadConfig } from "./config.ts";
import { buildReport } from "./digest.ts";
import { createIssue, downloadText, type Fetch } from "./http.ts";
import { render } from "./report.ts";

export interface Dependencies {
  env: Record<string, string | undefined>;
  logs: Sender;
  cloudwatch: Sender;
  ssm: Sender;
  fetch: Fetch;
  now: () => Date;
  wait: (milliseconds: number) => Promise<void>;
}

export function createHandler(dependencies: () => Dependencies) {
  return async (): Promise<{ issue: string }> => {
    const { env, logs, cloudwatch, ssm, fetch, now, wait } = dependencies();
    const config = loadConfig(env);
    const report = await buildReport(config, now(), {
      query: (queryString, period) =>
        runInsightsQuery(
          logs,
          { logGroupNames: config.logGroupNames, queryString, start: period.start, end: period.end },
          {
            wait,
            pollMilliseconds: 2000,
            maxPolls: 300,
          },
        ),
      blocked: async (period) =>
        config.webAcl && (await wafBlockedRequests(cloudwatch, config.webAcl, period.start, period.end)),
      alarms: (period) => alarmHistory(cloudwatch, config.alarmNames, period.start, period.end),
      asn: async () => parseAsnDatabase(await downloadText(fetch, config.asnDatabaseUrl)),
    });
    const token = await secureParameter(ssm, config.tokenParameter);
    const issue = await createIssue(fetch, token, config.repository, { ...render(report), labels: config.labels });
    console.log(JSON.stringify({ issue }));
    return { issue };
  };
}

export const handler = createHandler(() => ({
  env: process.env,
  logs: new CloudWatchLogsClient({}),
  cloudwatch: new CloudWatchClient({}),
  ssm: new SSMClient({}),
  fetch: (input, init) => globalThis.fetch(input, init),
  now: () => new Date(),
  wait: sleep,
}));
