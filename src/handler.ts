import process from "node:process";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { CloudWatchLogsClient } from "@aws-sdk/client-cloudwatch-logs";
import { SSMClient } from "@aws-sdk/client-ssm";
import { parseAsnDatabase } from "./asn.ts";
import { alarmHistory, runInsightsQuery, type Sender, secureParameter, sleep, wafBlockedRequests } from "./aws.ts";
import { type Config, loadConfig } from "./config.ts";
import { buildReport } from "./digest.ts";
import { installationToken } from "./github-app.ts";
import { createIssue, downloadText, type Fetch, type GitHubClient } from "./http.ts";
import { previousDays } from "./period.ts";
import { render } from "./report.ts";

const POLL_MILLISECONDS = 2000;
const DEFAULT_TIME_LIMIT_MILLISECONDS = 300_000;
// Leaves time to post the digest, or the failure, after the queries give up.
const RESERVED_MILLISECONDS = 60_000;
const MAX_ERROR_LENGTH = 2000;
const ACCOUNT_ID = /\b\d{12}\b/gu;
const FENCE = /`{3,}/gu;
const SDK_ATTEMPTS = 6;

function describeError(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return text.replace(ACCOUNT_ID, "<account id>").replace(FENCE, "'''").slice(0, MAX_ERROR_LENGTH);
}

async function digest(config: Config, dependencies: Dependencies, client: () => Promise<GitHubClient>) {
  const { logs, cloudwatch, fetch, now, wait } = dependencies;
  const deadline = Date.now() + dependencies.timeLimit() - RESERVED_MILLISECONDS;
  const report = await buildReport(config, now(), {
    query: (queryString, period) =>
      runInsightsQuery(
        logs,
        { logGroupNames: config.logGroupNames, queryString, start: period.start, end: period.end },
        { wait, pollMilliseconds: POLL_MILLISECONDS, timeLeft: () => deadline - Date.now() },
      ),
    blocked: async (period) =>
      config.webAcl && (await wafBlockedRequests(cloudwatch, config.webAcl, period.start, period.end)),
    alarms: (period) => alarmHistory(cloudwatch, config.alarmNames, period.start, period.end),
    asn: async () => parseAsnDatabase(await downloadText(fetch, config.asnDatabaseUrl)),
  });
  return await createIssue(await client(), config.repository, { ...render(report), labels: config.labels });
}

async function githubToken(config: Config, dependencies: Dependencies): Promise<string> {
  if (config.auth.kind === "token") {
    return await secureParameter(dependencies.ssm, config.auth.parameter);
  }
  const privateKey = await secureParameter(dependencies.ssm, config.auth.privateKeyParameter);
  return await installationToken(
    dependencies.fetch,
    { appId: config.auth.appId, privateKey },
    config.repository,
    dependencies.now(),
  );
}

async function reportFailure(config: Config, dependencies: Dependencies, client: GitHubClient, error: unknown) {
  const period = previousDays(dependencies.now(), config.days, config.timeZone);
  const range = `${period.days[0]} – ${period.days.at(-1)}`;
  await createIssue(client, config.repository, {
    title: `${config.title}: failed for ${range}`,
    body: [
      `The digest for ${range} could not be created. The function will run again on its next schedule.`,
      "```",
      describeError(error),
      "```",
    ].join("\n\n"),
    labels: config.labels,
  });
}

function createHandler(dependencies: () => Dependencies) {
  return async (_event?: unknown, context?: LambdaContext): Promise<{ issue: string }> => {
    const resolved = dependencies();
    const withContext: Dependencies = context
      ? { ...resolved, timeLimit: () => context.getRemainingTimeInMillis() }
      : resolved;
    const config = loadConfig(withContext.env);
    let github: GitHubClient | undefined;
    const client = async () => {
      github ??= {
        fetch: withContext.fetch,
        token: await githubToken(config, withContext),
        wait: withContext.wait,
      };
      return github;
    };
    try {
      const issue = await digest(config, withContext, client);
      console.log(JSON.stringify({ issue }));
      return { issue };
    } catch (error) {
      const failure = await client()
        .then((ready) => reportFailure(config, withContext, ready, error))
        .then(
          () => undefined,
          (reportError: unknown) => describeError(reportError),
        );
      console.log(JSON.stringify({ error: describeError(error), ...(failure ? { reportError: failure } : {}) }));
      throw error;
    }
  };
}

const handler = createHandler(() => ({
  env: process.env,
  logs: new CloudWatchLogsClient({ maxAttempts: SDK_ATTEMPTS, retryMode: "adaptive" }),
  cloudwatch: new CloudWatchClient({ maxAttempts: SDK_ATTEMPTS, retryMode: "adaptive" }),
  ssm: new SSMClient({ maxAttempts: SDK_ATTEMPTS }),
  fetch: (input, init) => globalThis.fetch(input, init),
  now: () => new Date(),
  wait: sleep,
  timeLimit: () => DEFAULT_TIME_LIMIT_MILLISECONDS,
}));

export interface Dependencies {
  env: Record<string, string | undefined>;
  logs: Sender;
  cloudwatch: Sender;
  ssm: Sender;
  fetch: Fetch;
  now: () => Date;
  wait: (milliseconds: number) => Promise<void>;
  timeLimit: () => number;
}

export interface LambdaContext {
  getRemainingTimeInMillis: () => number;
}

export { createHandler, describeError, handler };
