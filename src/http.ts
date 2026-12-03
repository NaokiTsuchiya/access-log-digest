import { gunzipSync } from "node:zlib";

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export async function downloadText(fetcher: Fetch, url: string): Promise<string> {
  const response = await fetcher(url);
  if (!response.ok) {
    throw new Error(`GET ${url} returned ${response.status}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return (gzip ? gunzipSync(bytes) : bytes).toString("utf8");
}

export const ISSUE_BODY_LIMIT = 65_000;

export interface Issue {
  title: string;
  body: string;
  labels: string[];
}

export async function createIssue(fetcher: Fetch, token: string, repository: string, issue: Issue): Promise<string> {
  const body =
    issue.body.length > ISSUE_BODY_LIMIT ? `${issue.body.slice(0, ISSUE_BODY_LIMIT)}\n\n_(truncated)_` : issue.body;
  const response = await fetcher(`https://api.github.com/repos/${repository}/issues`, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "access-log-digest",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({ title: issue.title, body, labels: issue.labels }),
  });
  if (!response.ok) {
    throw new Error(`Creating an issue in ${repository} returned ${response.status}: ${await response.text()}`);
  }
  // biome-ignore lint/style/useNamingConvention: GitHub API response key
  const created = (await response.json()) as { html_url: string };
  return created.html_url;
}
