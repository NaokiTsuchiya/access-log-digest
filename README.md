# access-log-digest

An AWS Lambda function that reads a week of access logs from CloudWatch Logs and posts a summary as a GitHub issue. It is meant to run on a schedule (for example, an EventBridge rule once a week) so that a person, or an AI assistant that reads the issue, can spot scans and unusual traffic without reading raw logs.

Raw IP addresses never leave AWS. Every Logs Insights query either groups requests by network (IPv4 /24, IPv6 /48) or only counts distinct addresses, so the function itself never receives an address. Networks are labelled with their AS and country from a downloaded IP-to-ASN table, not by sending addresses to a lookup service.

This repository holds only the code. Which log groups to read, where to post, and the token all come from the deployment, so nothing environment specific lives here.

## What the issue contains

- Requests, distinct addresses and denied requests (`"denied": true`) per day, in the configured time zone. Days without any record are called out, since they can mean either no traffic or that logging was turned off.
- Top networks with request and address counts, AS and country.
- Scan-like paths (matched by `SCAN_PATTERN`), top paths, user agents, referers and methods.
- Optionally, AWS WAF blocked requests per day and per rule, and the state changes of chosen CloudWatch alarms.
- A Logs Insights query to look up the addresses behind a network when you need to block one.

Visitor-controlled text (paths, user agents, referers) is written inside code spans so that it cannot add links, mentions or formatting to the issue, and each cell is cut at 200 characters.

## Failures and retries

- Logs Insights queries run three at a time. AWS SDK calls retry throttling and server errors. A query that is still running when the time budget (the Lambda's remaining time minus one minute) runs out is stopped.
- Requests to GitHub and the IP-to-ASN download time out. Creating the issue retries server errors and rate limits.
- Before creating an issue, the function looks for a recent issue with the same title and returns it instead, so a retried invocation does not post the digest twice.
- If the digest cannot be built, the function opens an issue titled `<DIGEST_TITLE>: failed for <period>` with the error (12-digit AWS account IDs are masked) and then fails, so the invocation still shows up as an error.
- If the IP-to-ASN table cannot be downloaded, the digest is posted without AS and country and says so.

## Log format

Each log event must contain one JSON object with these keys. Text before the object (such as the request ID CloudFront Functions prepends) is ignored, and events without `"ip"` are skipped.

| key | required | meaning |
| --- | --- | --- |
| `ip` | yes | client address |
| `method` | yes | HTTP method |
| `uri` | yes | path, without the query string |
| `ua` | no | `User-Agent` |
| `referer` | no | `Referer` |
| `denied` | no | `true` when the request was refused (for example, failed basic authentication) |

A CloudFront Functions viewer request handler can write it with `console.log(JSON.stringify({ ip: event.viewer.ip, method: request.method, uri: request.uri, ua, referer, denied }))`.

## Configuration

All settings are environment variables.

| variable | required | default | meaning |
| --- | --- | --- | --- |
| `LOG_GROUP_NAMES` | yes | | comma-separated log groups to query |
| `GITHUB_REPOSITORY` | yes | | `owner/name` of the repository to open the issue in |
| `GITHUB_APP_ID` | one of the two ways | | ID of a GitHub App installed on `GITHUB_REPOSITORY` with Issues: read and write |
| `GITHUB_APP_PRIVATE_KEY_PARAMETER` | with `GITHUB_APP_ID` | | name of an SSM SecureString parameter holding that app's private key (PEM) |
| `GITHUB_TOKEN_PARAMETER` | one of the two ways | | name of an SSM SecureString parameter holding a GitHub token that can read and write issues there |
| `GITHUB_LABELS` | no | | comma-separated labels for the issue (they must exist) |
| `DIGEST_TITLE` | no | `Access log digest` | issue title prefix |
| `PERIOD_DAYS` | no | `7` | number of complete days before today to cover, up to 31 |
| `TIME_ZONE` | no | `UTC` | IANA time zone for day boundaries |
| `TOP_N` | no | `15` | rows per ranking, up to 100 |
| `SCAN_PATTERN` | no | see `src/config.ts` | Logs Insights regular expression for scan-like paths |
| `WAF_WEB_ACL_NAME` | no | | web ACL whose `BlockedRequests` metrics to include |
| `WAF_REGION` | no | | the metrics' `Region` dimension; leave empty for CloudFront web ACLs |
| `ALARM_NAMES` | no | | comma-separated CloudWatch alarms whose state changes to list |
| `ASN_DATABASE_URL` | no | `https://iptoasn.com/data/ip2asn-combined.tsv.gz` | IP-to-ASN table in the iptoasn.com TSV format (gzip or plain). Check the terms of the source you use |

The function calls CloudWatch Logs, CloudWatch and SSM in its own region, so deploy it in the region of the log groups (CloudFront Functions log to `us-east-1`, which is also where CloudFront WAF metrics live).

The country column is the country the AS is registered in, not where the visitor is.

## Deploying

Each release (created by the Release workflow) attaches a single bundled file, `index.mjs`, and its SHA-256. The AWS SDK is not bundled; the Lambda Node.js runtime provides it. The file also has a build provenance attestation, which you can check before pinning a new version:

```sh
gh attestation verify index.mjs --repo NaokiTsuchiya/access-log-digest
```

- Runtime: `nodejs24.x`, handler `index.handler`
- Memory: 512 MB (the IP-to-ASN table, about 30 MB of text, is held in memory once), timeout: 5 minutes
- Outbound internet access to the `ASN_DATABASE_URL` host and `api.github.com`
- Access to issues in `GITHUB_REPOSITORY`, in one of two ways:
  - **GitHub App (recommended)**: create an app with only the repository permission Issues: read and write, install it on the repository, and store its private key in SSM. Each run asks for a token that lasts an hour and can only touch issues in that repository, and nothing expires in between
  - **Token**: a fine-grained personal access token with Issues: read and write. When it expires, the digest stops and cannot report the failure either
- For a scheduled (asynchronous) invocation, set the maximum retry attempts to 0 or 1. A failure is already reported as an issue, and a retry within minutes rarely succeeds where the first run did not

Permissions the function needs:

| action | resource |
| --- | --- |
| `logs:StartQuery` | the log groups |
| `logs:GetQueryResults`, `logs:StopQuery` | `*` |
| `cloudwatch:ListMetrics`, `cloudwatch:GetMetricData` | `*` (only with `WAF_WEB_ACL_NAME`) |
| `cloudwatch:DescribeAlarmHistory` | the alarms (only with `ALARM_NAMES`) |
| `ssm:GetParameter` | the private key or token parameter |

A Terraform sketch that pins a release and checks its hash:

```hcl
locals {
  digest_version = "v0.1.0"
  digest_sha256  = "<sha256 from index.mjs.sha256>"
}

data "http" "digest" {
  url = "https://github.com/NaokiTsuchiya/access-log-digest/releases/download/${local.digest_version}/index.mjs"

  lifecycle {
    postcondition {
      condition     = sha256(self.response_body) == local.digest_sha256
      error_message = "index.mjs does not match the pinned hash"
    }
  }
}

data "archive_file" "digest" {
  type             = "zip"
  output_path      = "${path.module}/digest.zip"
  output_file_mode = "0644"

  source {
    content  = data.http.digest.response_body
    filename = "index.mjs"
  }
}
```

Then create the function from `data.archive_file.digest`, an EventBridge schedule that invokes it, and the token parameter.

## Development

```sh
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm test        # node:test with 100% coverage, from the example tests only; writes lcov.info
npm run test:properties  # fast-check properties in *.property.test.ts, not counted for coverage
npm run test:snapshots  # compare with src/snapshots/, not counted for coverage
npm run snapshot  # rewrite src/snapshots/ after an intended change to the issue or the queries; review the diff
npm run build   # dist/index.mjs
npm run e2e     # runs dist/index.mjs end to end against fake AWS and GitHub services on localhost
npm run test:mutation  # Stryker: mutates src/ and runs the tests that cover each change, about 2 minutes
```

The mutation test uses every test in `src/` (examples, properties and snapshots), because a bug that any of them catches is caught. Each file has a floor in `mutation-baseline.json`, a little below its score so that the random property tests don't flip it; `node scripts/mutation.ts check` fails when a file is below its floor or has none. On a pull request, CI mutates only the source files that changed, or whose tests changed (`scripts/lib/mutation.ts`), and everything when the setup, the snapshots or the shared test helpers change. Pushes to `main` and releases mutate everything. The report is printed and written to `reports/mutation/`. It changes the files in `src/` while it runs (`inPlace`, because Stryker cannot rewrite `tsconfig.json` with TypeScript 7) and puts them back at the end, so don't edit them meanwhile.

The properties are listed in [`src/snapshots/properties.md`](src/snapshots/properties.md), so that they can be reviewed without reading the tests. The list is made from the test names: `npm run test:snapshots` fails when a property was added, renamed or removed without it, and `npm run snapshot` rewrites it.

On a pull request from this repository, CI posts the coverage of `npm test` as a comment (`scripts/coverage-comment.ts`) and updates the same comment on each push, also when the coverage check fails. Pull requests from forks get no comment, because their token cannot write.

Run the Release workflow on `main` with a version such as `v0.2.0` to tag and publish a release. It runs the same CI workflow first and publishes only if every check passes.

## License

MIT
