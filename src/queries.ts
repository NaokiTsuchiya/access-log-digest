// Every query reads one JSON object per log event with the keys documented in the README
// ("ip", "method", "uri", "ua", "referer", "denied"). Raw addresses never leave the query:
// sources are grouped by an IPv4 /24 or IPv6 /48 prefix, and other queries only count them.
const PRELUDE = [
  'filter @message like /"ip":"/',
  'parse @message /"ip":"(?<ip>[^"]*)"/',
  'parse @message /"method":"(?<method>[^"]*)"/',
  'parse @message /"uri":"(?<uri>[^"]*)"/',
  'parse @message /"ua":"(?<ua>[^"]*)"/',
  'parse @message /"referer":"(?<referer>[^"]*)"/',
  'parse @message /"denied":(?<denied>true)/',
];

function query(...steps: string[]): string {
  return [...PRELUDE, ...steps].join("\n| ");
}

export function regexLiteral(pattern: string): string {
  return `/${pattern.replace(/(?<!\\)\//gu, "\\/")}/`;
}

export interface Queries {
  totals: string;
  hourly: string;
  sources: string;
  scans: string;
  paths: string;
  agents: string;
  referers: string;
  methods: string;
}

export function buildQueries(top: number, scanPattern: string): Queries {
  const ranked = (by: string) => [
    `stats count(*) as requests, count_distinct(ip) as addresses by ${by}`,
    "sort requests desc",
    `limit ${top}`,
  ];
  return {
    totals: query("stats count(*) as requests, count_distinct(ip) as addresses, count(denied) as denied"),
    hourly: query("stats count(*) as requests, count(denied) as denied by bin(1h)"),
    sources: query(
      String.raw`parse ip /^(?<v4>\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/`,
      "parse ip /^(?<v6>[0-9a-fA-F]{1,4}:[0-9a-fA-F]{1,4}:[0-9a-fA-F]{1,4}):/",
      'fields ip, denied, coalesce(v4, v6, "unknown") as network',
      "stats count(*) as requests, count_distinct(ip) as addresses, count(denied) as denied by network",
      "sort requests desc",
      `limit ${top}`,
    ),
    scans: query(`filter uri like ${regexLiteral(scanPattern)}`, ...ranked("uri")),
    paths: query(...ranked("uri")),
    agents: query(...ranked("ua")),
    referers: query("filter ispresent(referer)", ...ranked("referer")),
    methods: query("stats count(*) as requests by method", "sort requests desc"),
  };
}
