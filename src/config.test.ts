import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_ASN_DATABASE_URL, DEFAULT_SCAN_PATTERN, loadConfig } from "./config.ts";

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
      tokenParameter: "/digest/token",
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

  it("rejects missing or invalid values", () => {
    assert.throws(() => loadConfig({ ...minimal, LOG_GROUP_NAMES: " , " }), /LOG_GROUP_NAMES is required/);
    assert.throws(() => loadConfig({ ...minimal, GITHUB_TOKEN_PARAMETER: " " }), /GITHUB_TOKEN_PARAMETER is required/);
    assert.throws(() => loadConfig({ ...minimal, GITHUB_REPOSITORY: "repo" }), /owner\/name/);
    assert.throws(() => loadConfig({ ...minimal, PERIOD_DAYS: "0" }), /PERIOD_DAYS must be a positive integer/);
    assert.throws(() => loadConfig({ ...minimal, TOP_N: "1.5" }), /TOP_N must be a positive integer/);
    assert.throws(() => loadConfig({ ...minimal, TIME_ZONE: "Mars/Base" }), /not a valid time zone/);
  });
});
