# blog dev: 2026-11-30 – 2026-12-06

Period: 2026-11-30 – 2026-12-06 (Asia/Tokyo). Log groups: `/aws/cloudfront/function/example`.

Addresses are grouped by IPv4 /24 or IPv6 /48. Country and AS come from the network's announcement, not from the visitor's location.

**Total**: 12 requests from 3 addresses, 2 denied.

**Days without any record**: 2026-12-01. Either nothing reached the function or logging was turned off; check the alarm history below.

## Requests per day

| day | requests | denied |
| --- | --- | --- |
| `2026-11-30` | 12 | 2 |
| `2026-12-01` | 0 | 0 |

## Top sources

| network | requests | addresses | denied | AS | country |
| --- | --- | --- | --- | --- | --- |
| `192.0.2.0/24` | 10 | 2 | 2 | `AS64500 DOC-NET` | `US` |
| `unknown` | 2 | 1 | 0 | - | - |

## Scan-like paths

| path | requests | addresses |
| --- | --- | --- |
| `/wp-login.php` | 4 | 1 |
| `/.env` |  |  |

## Top paths

| path | requests | addresses |
| --- | --- | --- |
| `/` | 8 | 3 |

## User agents

| user agent | requests | addresses |
| --- | --- | --- |
| - | 1 | 1 |

## Referers

_none_

## Methods

| method | requests |
| --- | --- |
| `GET` | 12 |

## Alarm history

_none_

## Finding the addresses behind a network

Run this in CloudWatch Logs Insights on the same log groups, replacing the prefix (for `192.0.2.0/24`, use `192.0.2.`):

```
filter @message like '"ip":"192.0.2.'
| parse @message /"ip":"(?<ip>[^"]*)"/
| stats count(*) as requests by ip
| sort requests desc
```
