import type { Report } from "../report.ts";

const base: Report = {
  title: "blog dev",
  logGroupNames: ["/aws/cloudfront/function/example"],
  firstDay: "2026-11-30",
  lastDay: "2026-12-06",
  timeZone: "Asia/Tokyo",
  totals: { requests: 12, addresses: 3, denied: 2 },
  days: [
    { day: "2026-11-30", requests: 12, denied: 2 },
    { day: "2026-12-01", requests: 0, denied: 0 },
  ],
  sources: [
    { network: "192.0.2.0/24", requests: 10, addresses: 2, denied: 2, asn: "AS64500 DOC-NET", country: "US" },
    { network: "unknown", requests: 2, addresses: 1, denied: 0 },
  ],
  scans: [{ uri: "/wp-login.php", requests: "4", addresses: "1" }, { uri: "/.env" }],
  paths: [{ uri: "/", requests: "8", addresses: "3" }],
  agents: [{ requests: "1", addresses: "1" }],
  referers: [],
  methods: [{ method: "GET", requests: "12" }],
  alarms: [],
};

export { base };
