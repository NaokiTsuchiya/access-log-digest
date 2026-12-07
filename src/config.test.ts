import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_ASN_DATABASE_URL, DEFAULT_SCAN_PATTERN, loadConfig } from "./config.ts";

const LOG_GROUP_NAMES = /LOG_GROUP_NAMES is required/u;
const REPOSITORY_REQUIRED = /GITHUB_REPOSITORY is required/u;
const EITHER_AUTH = /Set either GITHUB_TOKEN_PARAMETER, or both GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY_PARAMETER/u;
const APP_ID_NUMBER = /GITHUB_APP_ID must be a number/u;
const OWNER_NAME = /owner\/name/u;
const PERIOD_DAYS_MUST = /PERIOD_DAYS must be an integer from 1 to 31/u;
const TOP_MUST_POSITIVE = /TOP_N must be an integer from 1 to 100/u;
const NOT_VALID_TIME = /not a valid time zone/u;

const minimal = {
  LOG_GROUP_NAMES: "/aws/example",
  GITHUB_REPOSITORY: "owner/repo",
  GITHUB_TOKEN_PARAMETER: "/digest/token",
};

describe("loadConfig", () => {
  it("fills defaults", () => {
    assert.deepEqual(loadConfig(minimal), {
      title: "Access log digest",
      logGroupNames: ["/aws/example"],
      repository: "owner/repo",
      auth: { kind: "token", parameter: "/digest/token" },
      labels: [],
      days: 7,
      timeZone: "UTC",
      top: 15,
      scanPattern: DEFAULT_SCAN_PATTERN,
      asnDatabaseUrl: DEFAULT_ASN_DATABASE_URL,
      alarmNames: [],
    });
  });

  it("reads every option", () => {
    const config = loadConfig({
      ...minimal,
      LOG_GROUP_NAMES: " /a , /b ,",
      DIGEST_TITLE: "site",
      GITHUB_LABELS: "access-log, weekly",
      PERIOD_DAYS: "3",
      TIME_ZONE: "Asia/Tokyo",
      TOP_N: "5",
      SCAN_PATTERN: "wp-",
      ASN_DATABASE_URL: "https://example.com/db.tsv",
      WAF_WEB_ACL_NAME: "acl",
      WAF_REGION: "ap-northeast-1",
      ALARM_NAMES: "a,b",
    });
    assert.deepEqual(config.logGroupNames, ["/a", "/b"]);
    assert.deepEqual(config.labels, ["access-log", "weekly"]);
    assert.equal(config.title, "site");
    assert.equal(config.days, 3);
    assert.equal(config.timeZone, "Asia/Tokyo");
    assert.equal(config.top, 5);
    assert.equal(config.scanPattern, "wp-");
    assert.equal(config.asnDatabaseUrl, "https://example.com/db.tsv");
    assert.deepEqual(config.webAcl, { name: "acl", region: "ap-northeast-1" });
    assert.deepEqual(config.alarmNames, ["a", "b"]);
    assert.deepEqual(loadConfig({ ...minimal, WAF_WEB_ACL_NAME: "acl" }).webAcl, { name: "acl" });
  });
});

describe("loadConfig GitHub authentication", () => {
  it("reads GitHub App credentials instead of a token", () => {
    const app = {
      ...minimal,
      GITHUB_TOKEN_PARAMETER: "",
      GITHUB_APP_ID: "123",
      GITHUB_APP_PRIVATE_KEY_PARAMETER: "/k",
    };
    assert.deepEqual(loadConfig(app).auth, { kind: "app", appId: "123", privateKeyParameter: "/k" });
    assert.throws(() => loadConfig({ ...app, GITHUB_APP_ID: "abc" }), APP_ID_NUMBER);
    assert.throws(() => loadConfig({ ...app, GITHUB_APP_PRIVATE_KEY_PARAMETER: "" }), EITHER_AUTH);
    assert.throws(() => loadConfig({ ...app, GITHUB_TOKEN_PARAMETER: "/t" }), EITHER_AUTH);
  });

  it("rejects missing or invalid values", () => {
    assert.throws(() => loadConfig({ ...minimal, LOG_GROUP_NAMES: " , " }), LOG_GROUP_NAMES);
    assert.throws(() => loadConfig({ ...minimal, GITHUB_TOKEN_PARAMETER: " " }), EITHER_AUTH);
    assert.throws(() => loadConfig({ ...minimal, GITHUB_REPOSITORY: " " }), REPOSITORY_REQUIRED);
    assert.throws(() => loadConfig({ ...minimal, GITHUB_REPOSITORY: "repo" }), OWNER_NAME);
    assert.throws(() => loadConfig({ ...minimal, PERIOD_DAYS: "0" }), PERIOD_DAYS_MUST);
    assert.throws(() => loadConfig({ ...minimal, TOP_N: "1.5" }), TOP_MUST_POSITIVE);
    assert.throws(() => loadConfig({ ...minimal, PERIOD_DAYS: "32" }), PERIOD_DAYS_MUST);
    assert.throws(() => loadConfig({ ...minimal, TOP_N: "101" }), TOP_MUST_POSITIVE);
    assert.throws(() => loadConfig({ ...minimal, TIME_ZONE: "Mars/Base" }), NOT_VALID_TIME);
  });
});
