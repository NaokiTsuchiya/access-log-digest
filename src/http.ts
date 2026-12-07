import { gunzipSync } from "node:zlib";

const GITHUB_API = "https://api.github.com";
const GITHUB_TIMEOUT_MILLISECONDS = 30_000;
const DOWNLOAD_TIMEOUT_MILLISECONDS = 60_000;
const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;
const GITHUB_ATTEMPTS = 3;
const RETRY_BASE_MILLISECONDS = 2000;
const RECENT_ISSUES = 50;
const ISSUE_BODY_LIMIT = 65_000;
const GZIP_MAGIC = [0x1f, 0x8b];
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;

async function downloadText(fetcher: Fetch, url: string): Promise<string> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MILLISECONDS) });
  if (!response.ok) {
    throw new Error(`GET ${url} returned ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_DOWNLOAD_BYTES) {
    throw new Error(`GET ${url} returned more than ${MAX_DOWNLOAD_BYTES} bytes`);
  }
  const gzip = bytes[0] === GZIP_MAGIC[0] && bytes[1] === GZIP_MAGIC[1];
  return (gzip ? gunzipSync(bytes, { maxOutputLength: MAX_DOWNLOAD_BYTES * 4 }) : bytes).toString("utf8");
}

function retryable(response: Response): boolean {
  return response.status === HTTP_TOO_MANY_REQUESTS || response.status >= HTTP_SERVER_ERROR;
}

function github(
  client: Pick<GitHubClient, "fetch" | "token">,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  return client.fetch(`${GITHUB_API}${path}`, {
    ...init,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${client.token}`,
      "content-type": "application/json",
      "user-agent": "access-log-digest",
      "x-github-api-version": "2022-11-28",
    },
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MILLISECONDS),
  });
}

async function findIssue(client: GitHubClient, repository: string, title: string): Promise<string | undefined> {
  const response = await github(
    client,
    `/repos/${repository}/issues?state=all&sort=created&direction=desc&per_page=${RECENT_ISSUES}`,
  );
  if (!response.ok) {
    throw new Error(`Listing issues in ${repository} returned ${response.status}: ${await response.text()}`);
  }
  // biome-ignore lint/style/useNamingConvention: GitHub API response keys
  const issues = (await response.json()) as { title: string; html_url: string; pull_request?: unknown }[];
  return issues.find((issue) => issue.pull_request === undefined && issue.title === title)?.html_url;
}

// Returns the existing issue when one with the same title was already created, so a retried
// invocation or a retried request does not post the digest twice.
async function createIssue(client: GitHubClient, repository: string, issue: Issue): Promise<string> {
  const body =
    issue.body.length > ISSUE_BODY_LIMIT ? `${issue.body.slice(0, ISSUE_BODY_LIMIT)}\n\n_(truncated)_` : issue.body;
  let failure = "";
  for (let attempt = 1; attempt <= GITHUB_ATTEMPTS; attempt += 1) {
    // biome-ignore lint/performance/noAwaitInLoops: each attempt checks for the issue the previous one may have created
    const existing = await findIssue(client, repository, issue.title);
    if (existing) {
      return existing;
    }
    const response = await github(client, `/repos/${repository}/issues`, {
      method: "POST",
      body: JSON.stringify({ title: issue.title, body, labels: issue.labels }),
    });
    if (response.ok) {
      // biome-ignore lint/style/useNamingConvention: GitHub API response key
      const created = (await response.json()) as { html_url: string };
      return created.html_url;
    }
    failure = `Creating an issue in ${repository} returned ${response.status}: ${await response.text()}`;
    if (!retryable(response) || attempt === GITHUB_ATTEMPTS) {
      break;
    }
    await client.wait(RETRY_BASE_MILLISECONDS * 2 ** (attempt - 1));
  }
  throw new Error(failure);
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface GitHubClient {
  fetch: Fetch;
  token: string;
  wait: (milliseconds: number) => Promise<void>;
}

export interface Issue {
  title: string;
  body: string;
  labels: string[];
}

export { createIssue, downloadText, findIssue, github, ISSUE_BODY_LIMIT };
