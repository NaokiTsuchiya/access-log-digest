import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { createIssue, downloadText, ISSUE_BODY_LIMIT } from "./http.ts";

const RETURNED_503 = /returned 503/u;
const RETURNED_403 = /returned 403: nope/u;

const TRUNCATED = /_\(truncated\)_$/u;

describe("downloadText", () => {
  it("reads plain and gzipped bodies", async () => {
    assert.equal(await downloadText(async () => new Response("plain"), "https://example.com/a"), "plain");
    assert.equal(await downloadText(async () => new Response(gzipSync("zipped")), "https://example.com/b"), "zipped");
  });

  it("fails on an error status", async () => {
    await assert.rejects(
      downloadText(async () => new Response("", { status: 503 }), "https://example.com/c"),
      RETURNED_503,
    );
  });
});

describe("createIssue", () => {
  it("posts the issue and returns its URL", async () => {
    let request: { url: string; init: RequestInit | undefined } | undefined;
    const url = await createIssue(
      (input, init) => {
        request = { url: input, init };
        // biome-ignore lint/style/useNamingConvention: GitHub API response key
        return Promise.resolve(Response.json({ html_url: "https://github.com/o/r/issues/1" }, { status: 201 }));
      },
      "secret",
      "o/r",
      { title: "t", body: "x".repeat(ISSUE_BODY_LIMIT + 1), labels: ["l"] },
    );
    assert.equal(url, "https://github.com/o/r/issues/1");
    assert.equal(request?.url, "https://api.github.com/repos/o/r/issues");
    assert.equal(new Headers(request?.init?.headers).get("authorization"), "Bearer secret");
    const sent = JSON.parse(String(request?.init?.body)) as { title: string; body: string; labels: string[] };
    assert.equal(sent.title, "t");
    assert.deepEqual(sent.labels, ["l"]);
    assert.match(sent.body, TRUNCATED);
  });

  it("keeps short bodies and reports failures", async () => {
    let body = "";
    await createIssue(
      (_input, init) => {
        body = String(init?.body);
        // biome-ignore lint/style/useNamingConvention: GitHub API response key
        return Promise.resolve(Response.json({ html_url: "u" }));
      },
      "t",
      "o/r",
      { title: "t", body: "short", labels: [] },
    );
    assert.equal(JSON.parse(body).body, "short");
    await assert.rejects(
      createIssue(async () => new Response("nope", { status: 403 }), "t", "o/r", { title: "t", body: "", labels: [] }),
      RETURNED_403,
    );
  });
});
