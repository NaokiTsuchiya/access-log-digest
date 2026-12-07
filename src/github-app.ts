import { createSign } from "node:crypto";
import { type Fetch, github } from "./http.ts";

const CLOCK_SKEW_SECONDS = 60;
const JWT_LIFETIME_SECONDS = 540;

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString("base64url");
}

function appJwt(appId: string, privateKey: string, now: Date): string {
  const issuedAt = Math.floor(now.getTime() / 1000) - CLOCK_SKEW_SECONDS;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ iat: issuedAt, exp: issuedAt + JWT_LIFETIME_SECONDS, iss: appId }));
  const signature = createSign("RSA-SHA256").update(`${header}.${payload}`).sign(privateKey);
  return `${header}.${payload}.${base64url(signature)}`;
}

async function json<Body>(response: Response, action: string): Promise<Body> {
  if (!response.ok) {
    throw new Error(`${action} returned ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as Body;
}

// Exchanges the app's private key for an installation token limited to writing issues in one repository.
async function installationToken(fetcher: Fetch, app: GitHubApp, repository: string, now: Date): Promise<string> {
  const client = { fetch: fetcher, token: appJwt(app.appId, app.privateKey, now) };
  const installation = await json<{ id: number }>(
    await github(client, `/repos/${repository}/installation`),
    `Finding the app installation for ${repository}`,
  );
  const created = await json<{ token: string }>(
    await github(client, `/app/installations/${installation.id}/access_tokens`, {
      method: "POST",
      body: JSON.stringify({ repositories: [repository.split("/")[1]], permissions: { issues: "write" } }),
    }),
    "Creating an installation token",
  );
  return created.token;
}

export interface GitHubApp {
  appId: string;
  privateKey: string;
}

export { appJwt, installationToken };
