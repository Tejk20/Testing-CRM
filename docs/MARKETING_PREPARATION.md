# Marketing analytics preparation — development only

Open `/live/marketing-performance` after signing into the React CRM. This is an additive automation-owned feature. The existing `/analytics` placeholder and Nihar's `integrations/analytics` module are unchanged. Existing Gmail, campaign, payment and task automation implementations are unchanged.

## Implemented now

- Organization-scoped website configuration: public origin, optional numeric GA4 property ID and Search Console property. Version checks prevent stale overwrites. Saving identifiers **never verifies ownership or connects a provider**. No secrets or tokens are accepted by these forms.
- Live reports stay `not_connected` with null metrics, not fictitious zeros. An explicit synthetic demo supports 1–31 day date filters and a chart. It is never mixed into live traffic.
- Screaming Frog internal CSV import: UTF-8, at most 1 MiB, 500 rows, 40 unique columns. Required headers: Address, Status Code, Content Type. Optional checks: Title 1, Meta Description 1, H1-1. HTML missing-field checks apply only to HTTP 200 HTML pages; assets are not flagged for missing titles. Errors/failed URLs and redirects are counted separately.
- Imports use only the configured hostname. Query strings/fragments are stripped from stored URL evidence and query variants are merged. At most 200 findings are displayed; totals include all findings found in the import. The CSV does not prove ownership, visitor counts, competitor rankings, or complete SEO health. No arbitrary SEO/AEO/GEO score is generated. Reimporting identical bytes within an organization returns the same audit.
- Prepared event definitions: `generate_lead`, `sign_up`, `campaign_landing_view`. Local validation checks allowed properties; it stores and transmits no events. Use only controlled system identifiers, never names, email addresses, private inbox content, passwords, query strings or free text. This schema check is not a general personal-data detection service.
- Rule previews: a clearly labelled synthetic traffic-drop example, disconnected search-click evidence, and broken-page evidence from the latest uploaded audit. Percentage rules require a minimum baseline. **No rules create tasks, notifications or emails.**

CEO/Admin manage configuration/imports. Sales can read reports, load demos and validate synthetic examples. Accounts/Operations cannot access this feature. All endpoints require an active organization membership and Automation entitlement; existing plans are not changed. The current backend has no Marketing role. Add a proper Marketing role and permissions with the backend owner before giving marketing staff production access; do not grant CEO/Admin merely to bypass this.

## Safe demo

From repository root:

```powershell
.\backend\.venv\Scripts\python.exe demo_marketing_preparation.py
```

This uses an in-memory database, synthetic organization and reserved `example.test` website, blocks network connections, imports `docs/marketing_audit_sample.csv`, evaluates rules in dry run, and verifies that existing task/send counts are unchanged. Never use the synthetic example domain as a production property.

## API paths

Prefix: `/api/v1/integrations/automation/marketing/`

| Path | Method | Effect |
| --- | --- | --- |
| empty | GET | Configuration, disconnected sources, latest audit and preparation catalog |
| `configuration/` | POST | CEO/Admin-only versioned settings save |
| `demo-report/?start=YYYY-MM-DD&end=YYYY-MM-DD` | GET | Explicit synthetic report; no persistence |
| `audits/` | POST multipart `file` | CEO/Admin-only CSV parsing and scoped evidence storage |
| `events/validate/` | POST | Local schema validation, not an event collector |
| `rules/preview/` | GET | Dry-run evaluation only |

The disconnected and synthetic provider classes share a report interface. This is **not a completed live OAuth/API integration**. No GA4 tag, Clarity script, external crawler, analytics synchronization worker, Make scenario, paid service, or third-party data call is installed/enabled by this feature.

## After deployment

1. Identify the public marketing website separately from the authenticated CRM. Establish tracking consent and data retention requirements. Do not install page recording on private inbox/administration screens.
2. Create the GA4 property and web data stream; coordinate tag/event installation with the frontend owner. Map successful enquiry submissions and campaign identifiers to authoritative backend records for attribution.
3. Verify the Search Console property and collect actual search data. Deploying a site does not produce historical analytics or guarantee indexing/rankings.
4. Implement production read-only GA4/Search Console transports and separate OAuth authorization/token storage, using these provider/report contracts. Gmail tokens do not authorize Analytics. Configure exact deployed redirect URIs, refresh/revocation handling, property access checks and tenant isolation.
5. Add scheduled provider synchronization, quota/error handling, freshness indicators and historical snapshots. Keep missing/failed data unavailable rather than interpreting it as a traffic drop.
6. Connect the proper Marketing role/department and review alert thresholds, cooldowns, minimum samples, idempotency and recipients before enabling real task/notification actions. Human approval remains required for emails and business decisions.
7. Add Clarity/Bing citation imports or connectors only after verifying available API/export capabilities. Comprehensive competitor SEO/traffic and AI-visibility coverage may require paid access. A crawler checks technical pages; it does not measure audience traffic.

Reference contracts: [GA4 Data API](https://developers.google.com/analytics/devguides/reporting/data/v1), [Search Console API](https://developers.google.com/webmaster-tools/v1/searchanalytics/query), [Screaming Frog](https://www.screamingfrog.co.uk/seo-spider/).
