import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { createIssue, downloadText, type GitHubClient, ISSUE_BODY_LIMIT } from "./http.ts";

const RETURNED_503 = /returned 503/u;
const TOO_LARGE = /more than \d+ bytes/u;
const CREATE_403 = /Creating an issue in o\/r returned 403: nope/u;
const CREATE_502 = /Creating an issue in o\/r returned 502: busy/u;
const LIST_500 = /Listing issues in o\/r returned 500: down/u;
const LIST_URL = /^https:\/\/api\.github\.com\/repos\/o\/r\/issues\?state=all/u;
const TRUNCATED = /_\(truncated\)_$/u;
const ISSUES_PATH = "https://api.github.com/repos/o/r/issues";

interface Call {
  url: string;
  init: RequestInit | undefined;
}

// biome-ignore-start lint/style/useNamingConvention: GitHub API response keys
const EXISTING = [
  { title: "other", html_url: "https://github.com/o/r/issues/1" },
  { title: "digest", html_url: "https://github.com/o/r/pull/2", pull_request: {} },
];
// biome-ignore-end lint/style/useNamingConvention: GitHub API response keys

function server(posts: Response[], list: () => Response = () => Response.json(EXISTING)) {
  const calls: Call[] = [];
  const waits: number[] = [];
  const client: GitHubClient = {
    token: "secret",
    fetch: (url, init) => {
      calls.push({ url, init });
      return Promise.resolve(init?.method === "POST" ? (posts.shift() as Response) : list());
    },
    wait: (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  };
  return { calls, waits, client };
}

const issue = { title: "digest", body: "short", labels: ["l"] };

describe("downloadText", () => {
  it("reads plain and gzipped bodies with a timeout", async () => {
    let signal: AbortSignal | null | undefined;
    const plain = await downloadText((_url, init) => {
      signal = init?.signal;
      return Promise.resolve(new Response("plain"));
    }, "https://example.com/a");
    assert.equal(plain, "plain");
    assert.ok(signal instanceof AbortSignal);
    assert.equal(
      await downloadText(() => Promise.resolve(new Response(gzipSync("zipped"))), "https://example.com/b"),
      "zipped",
    );
  });

  it("fails on an error status or an oversized body", async () => {
    await assert.rejects(
      downloadText(() => Promise.resolve(new Response("", { status: 503 })), "https://example.com/c"),
      RETURNED_503,
    );
    await assert.rejects(
      downloadText(() => Promise.resolve(new Response(new Uint8Array(64 * 1024 * 1024 + 1))), "https://example.com/d"),
      TOO_LARGE,
    );
  });
});

describe("createIssue", () => {
  it("posts the issue and returns its URL", async () => {
    // biome-ignore lint/style/useNamingConvention: GitHub API response key
    const { calls, client } = server([Response.json({ html_url: "https://github.com/o/r/issues/3" }, { status: 201 })]);
    const url = await createIssue(client, "o/r", { ...issue, body: "x".repeat(ISSUE_BODY_LIMIT + 1) });
    assert.equal(url, "https://github.com/o/r/issues/3");
    assert.match(calls[0]?.url ?? "", LIST_URL);
    assert.equal(calls[1]?.url, ISSUES_PATH);
    assert.equal(new Headers(calls[1]?.init?.headers).get("authorization"), "Bearer secret");
    const sent = JSON.parse(String(calls[1]?.init?.body)) as { title: string; body: string; labels: string[] };
    assert.equal(sent.title, "digest");
    assert.deepEqual(sent.labels, ["l"]);
    assert.match(sent.body, TRUNCATED);
  });

  it("returns an issue that already has the title", async () => {
    const { calls, client } = server([], () =>
      // biome-ignore lint/style/useNamingConvention: GitHub API response key
      Response.json([...EXISTING, { title: "digest", html_url: "https://github.com/o/r/issues/4" }]),
    );
    assert.equal(await createIssue(client, "o/r", issue), "https://github.com/o/r/issues/4");
    assert.equal(calls.length, 1);
  });

  it("retries server errors and stops on client errors", async () => {
    const retried = server([
      new Response("busy", { status: 502 }),
      new Response("slow down", { status: 429 }),
      // biome-ignore lint/style/useNamingConvention: GitHub API response key
      Response.json({ html_url: "https://github.com/o/r/issues/5" }),
    ]);
    assert.equal(await createIssue(retried.client, "o/r", issue), "https://github.com/o/r/issues/5");
    assert.deepEqual(retried.waits, [2000, 4000]);

    const failing = server([1, 2, 3].map(() => new Response("busy", { status: 502 })));
    await assert.rejects(createIssue(failing.client, "o/r", issue), CREATE_502);
    assert.deepEqual(failing.waits, [2000, 4000]);

    const denied = server([new Response("nope", { status: 403 })]);
    await assert.rejects(createIssue(denied.client, "o/r", issue), CREATE_403);
    assert.deepEqual(denied.waits, []);
  });

  it("fails when the issues cannot be listed", async () => {
    const { client } = server([], () => new Response("down", { status: 500 }));
    await assert.rejects(createIssue(client, "o/r", issue), LIST_500);
  });
});
