const DEFAULT_SCAN_PATTERN =
  "(?i)(\\.php|\\.env|\\.git|\\.aws|\\.ssh|\\.sql|\\.bak|\\.ini|wp-|wordpress|phpmyadmin|cgi-bin|xmlrpc|/admin|/actuator|/vendor/|/boaform|/hnap1|/owa/|/console|/shell|/etc/passwd|\\.\\./)";

const DEFAULT_ASN_DATABASE_URL = "https://iptoasn.com/data/ip2asn-combined.tsv.gz";

const APP_ID = /^\d+$/u;
// Hourly bins for 31 days stay under the 1,000 rows a Logs Insights query returns by default.
const MAX_PERIOD_DAYS = 31;
const MAX_TOP_N = 100;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/u;

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function list(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

function positiveInteger(env: Env, name: string, fallback: number, max: number): number {
  const text = env[name]?.trim();
  if (!text) {
    return fallback;
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`${name} must be an integer from 1 to ${max}`);
  }
  return value;
}

function timeZone(env: Env): string {
  const value = env["TIME_ZONE"]?.trim() || "UTC";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: value }).resolvedOptions().timeZone;
  } catch (error) {
    throw new Error(`TIME_ZONE is not a valid time zone: ${value}`, { cause: error });
  }
}

function auth(env: Env): GitHubAuth {
  const tokenParameter = env["GITHUB_TOKEN_PARAMETER"]?.trim();
  const appId = env["GITHUB_APP_ID"]?.trim();
  const privateKeyParameter = env["GITHUB_APP_PRIVATE_KEY_PARAMETER"]?.trim();
  if (tokenParameter && !appId && !privateKeyParameter) {
    return { kind: "token", parameter: tokenParameter };
  }
  if (!tokenParameter && appId && privateKeyParameter) {
    if (!APP_ID.test(appId)) {
      throw new Error("GITHUB_APP_ID must be a number");
    }
    return { kind: "app", appId, privateKeyParameter };
  }
  throw new Error("Set either GITHUB_TOKEN_PARAMETER, or both GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY_PARAMETER");
}

function loadConfig(env: Env): Config {
  const logGroupNames = list(env["LOG_GROUP_NAMES"]);
  if (logGroupNames.length === 0) {
    throw new Error("LOG_GROUP_NAMES is required");
  }
  const repository = required(env, "GITHUB_REPOSITORY");
  if (!REPOSITORY.test(repository)) {
    throw new Error("GITHUB_REPOSITORY must be owner/name");
  }
  const webAclName = env["WAF_WEB_ACL_NAME"]?.trim();
  const webAclRegion = env["WAF_REGION"]?.trim();
  const config: Config = {
    title: env["DIGEST_TITLE"]?.trim() || "Access log digest",
    logGroupNames,
    repository,
    auth: auth(env),
    labels: list(env["GITHUB_LABELS"]),
    days: positiveInteger(env, "PERIOD_DAYS", 7, MAX_PERIOD_DAYS),
    timeZone: timeZone(env),
    top: positiveInteger(env, "TOP_N", 15, MAX_TOP_N),
    scanPattern: env["SCAN_PATTERN"]?.trim() || DEFAULT_SCAN_PATTERN,
    asnDatabaseUrl: env["ASN_DATABASE_URL"]?.trim() || DEFAULT_ASN_DATABASE_URL,
    alarmNames: list(env["ALARM_NAMES"]),
  };
  if (webAclName) {
    config.webAcl = webAclRegion ? { name: webAclName, region: webAclRegion } : { name: webAclName };
  }
  return config;
}

export interface Config {
  title: string;
  logGroupNames: string[];
  repository: string;
  auth: GitHubAuth;
  labels: string[];
  days: number;
  timeZone: string;
  top: number;
  scanPattern: string;
  asnDatabaseUrl: string;
  webAcl?: { name: string; region?: string };
  alarmNames: string[];
}

export type GitHubAuth =
  | { kind: "token"; parameter: string }
  | { kind: "app"; appId: string; privateKeyParameter: string };

export { DEFAULT_ASN_DATABASE_URL, DEFAULT_SCAN_PATTERN, loadConfig };
