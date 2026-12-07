import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, it } from "node:test";
import { appJwt, installationToken } from "./github-app.ts";

const INSTALLATION_404 = /Finding the app installation for o\/r returned 404: missing/u;
const BEARER_JWT = /^Bearer ey/u;
const TOKEN_403 = /Creating an installation token returned 403: denied/u;

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const now = new Date("2026-12-07T00:00:00Z");

function decode(part: string | undefined): Record<string, unknown> {
  return JSON.parse(Buffer.from(part ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
}

describe("appJwt", () => {
  it("signs a short-lived RS256 token for the app", () => {
    const [header, payload, signature] = appJwt("123", pem, now).split(".");
    assert.deepEqual(decode(header), { alg: "RS256", typ: "JWT" });
    const issuedAt = now.getTime() / 1000 - 60;
    assert.deepEqual(decode(payload), { iat: issuedAt, exp: issuedAt + 540, iss: "123" });
    const valid = createVerify("RSA-SHA256")
      .update(`${header}.${payload}`)
      .verify(publicKey, Buffer.from(signature ?? "", "base64url"));
    assert.ok(valid);
  });
});

describe("installationToken", () => {
  it("finds the installation and asks for an issues-only token for the repository", async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const token = await installationToken(
      (url, init) => {
        calls.push({ url, init });
        return Promise.resolve(Response.json(url.endsWith("/installation") ? { id: 42 } : { token: "ghs_x" }));
      },
      { appId: "123", privateKey: pem },
      "o/r",
      now,
    );
    assert.equal(token, "ghs_x");
    assert.deepEqual(
      calls.map((call) => call.url),
      ["https://api.github.com/repos/o/r/installation", "https://api.github.com/app/installations/42/access_tokens"],
    );
    assert.deepEqual(JSON.parse(String(calls[1]?.init?.body)), {
      repositories: ["r"],
      permissions: { issues: "write" },
    });
    assert.match(new Headers(calls[0]?.init?.headers).get("authorization") ?? "", BEARER_JWT);
  });

  it("reports failures from either step", async () => {
    const app = { appId: "123", privateKey: pem };
    await assert.rejects(
      installationToken(() => Promise.resolve(new Response("missing", { status: 404 })), app, "o/r", now),
      INSTALLATION_404,
    );
    await assert.rejects(
      installationToken(
        (url) =>
          Promise.resolve(
            url.endsWith("/installation") ? Response.json({ id: 1 }) : new Response("denied", { status: 403 }),
          ),
        app,
        "o/r",
        now,
      ),
      TOKEN_403,
    );
  });
});
