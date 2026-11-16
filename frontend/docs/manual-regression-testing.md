# Manual regression testing

15 November 2026. **Instructions to execute, not completed browser evidence.** Use a disposable test organization and fictional data. These manual form saves intentionally change test records; the audit itself did not call Django, run migrations or send notifications. No real money is processed.

## Start the existing local setup (Windows CMD)

Use two CMD windows and the already-prepared environment/database. If dependencies, database schema, accounts or licenses are missing, ask Sarvesh to prepare them separately. Do not run migrations, seed commands or database repair as part of this check.

Window 1 — Django:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\backend
call .venv\Scripts\activate.bat
set DJANGO_SETTINGS_MODULE=config.settings.local
python -B manage.py runserver 127.0.0.1:8000 --noreload
```

Window 2 — React:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev -- --host 127.0.0.1 --strictPort
```

Check [Django health](http://127.0.0.1:8000/health/) and open [real login](http://127.0.0.1:5173/connect/login). Use the same frontend origin/profile for every role: switching `localhost`/`127.0.0.1`, ports, profiles or devices changes browser-demo storage. Keep existing storage; never clear it to recover a failure. These development settings are not a production deployment guide.

## Accounts, routes and test records

Ask the existing backend/platform administrator for active **Sales**, **Accounts reviewer A**, **Accounts reviewer B**, **CEO**, **Operations** and **Admin** memberships in one licensed test organization, plus a user in a second organization. Distinct Accounts users are needed to demonstrate independent invoice issue. Missing memberships are a test dependency; do not grant superuser/staff or enable a role picker to bypass it.

`http://127.0.0.1:5173/connect/register` creates a real organization/CEO through the existing contract; it does not create Sales/Accounts users. `/login`, `/register` and `/onboarding` are separate previews. `/sales`, `/finance` and `/dashboard` remain public demo routes, not the integrated workspaces.

| Exact URL | Role / purpose |
| --- | --- |
| `http://127.0.0.1:5173/live/sales` | Sales overview; CEO may drill down with capabilities. |
| `http://127.0.0.1:5173/live/sales/prospects` | Prospect Master; lead-read permission. |
| `http://127.0.0.1:5173/live/sales/prospects/<prospectId>` | Replace token with actual saved UUID; details/calls. |
| `http://127.0.0.1:5173/live/sales/bookings/new?prospect=<prospectId>` | Confirmed-prospect booking form; deal-create permission. |
| `http://127.0.0.1:5173/live/sales/prospects/<prospectId>/convert?booking=<bookingId>` | Exact booking from previous step; supported customer create/link. |
| `http://127.0.0.1:5173/live/sales/bookings?booking=<bookingId>` | Booking detail, payments and submission. |
| `http://127.0.0.1:5173/live/sales/customers/<customerId>` | Exact live customer profile and separate local transactions. |
| `http://127.0.0.1:5173/live/finance?view=payments` | Accounts queue/review. |
| `http://127.0.0.1:5173/live/finance?view=invoices` | Accounts demo documents. |
| `http://127.0.0.1:5173/live/finance?view=receivables` | Accounts demo balances/customer history. |
| `http://127.0.0.1:5173/live/dashboard` | CEO only; other roles return to permitted home. |
| `http://127.0.0.1:5173/live/operations` | Operations landing. |
| `http://127.0.0.1:5173/live/settings` | Admin landing. |

Fictional prospect: `QA Workflow November 15`, `qa-workflow-1511@example.test`, phone `9000000123`, source `Referral`, status `qualified`, estimate `1000.00`, assignment Me. Choose a unique suffix if this test record already exists. Booking: `Fictional consulting service`, amount `1000`, today/past date and a clear test note. Keep IDs shown in URLs for comparison. Existing organization totals may contain other records: compare deltas or filter to this booking rather than expecting global totals to equal this example.

## Numbered happy-path checks

1. **LIVE wiring, runtime pending:** sign in at `/connect/login` as Sales. Expect `/live/sales`, permitted modular navigation and **no Dashboard sidebar link**. In F12 → Network, auth calls should use the configured Django origin, not demo auth. Multi-organization accounts select an offered membership, not an arbitrary role.
2. Open Prospect Master, add the fictional prospect and save once. Expect POST `/api/v1/leads/`, a visible saved record and stable ID. Open details, edit source, save. Search the loaded page by name/email; status filters/pagination should work. Search does not claim organization-wide matching. No extra local prospect master is created.
3. **DEMO:** on details choose **Add Call / Follow-up** four times with different responses/notes. Use valid today/past datetimes, appropriate contact method and next follow-up on/after interaction date. Expect separate chronological entries, latest identified and all earlier notes intact. To test overdue, use an earlier interaction and yesterday's next date. A newer entry replaces the effective schedule, not old history. No independently completable follow-up task exists yet.
4. Choose **Create booking**. Expect the dedicated shell page with contact/estimate prefill. Try Save without booking confirmation: validation, no booking. Cancel returns to prospect. Reopen, enter the fictional service/value/date and confirm/save once. Expect a local booking ID and customer-link next step. Before linking a customer, payment recording must be blocked.
5. **PARTIAL live + demo:** review conversion prefill. Prefer an existing matching customer; otherwise choose **Prepare a new customer**, edit supported fields and complete duplicate review. Expect customer POST only when required, Lead PATCH containing only `customer`, then confirming GET. Only after success should the booking/local journal show the customer ID. Prospect/history/status remain; no atomic conversion claim or automatic `won` update.
6. Open the customer's Sales profile. Expect Django profile/live-linked prospects and separately labelled DEMO notes/bookings/payments. Follow the booking link; IDs/title/amount must match. Legacy same-name bookings without this customer ID must not appear as its transactions.
7. **DEMO:** record Cash **200**, UPI **300** with reference `QA-UPI-1511`, Online **100** with `QA-ONLINE-1511` (unique suffixes if already used). Use valid dates. Save each once, then **Submit to Accounts**. Expect three pending local receipts, linked to the same booking/customer, and no payment/deal HTTP requests.
8. Sign out locally; sign in as Accounts A on the **same origin/profile**. Open payment reviews. Search the booking/customer, filter modes/status, inspect amounts/references/notes. Approve Cash; reject UPI with `Fictional reference mismatch`; leave Online pending. Expect reviewer/time/reason/audit, updated queues, no repeated terminal actions. These are the demo's single-decision rules, not backend verify-then-approve.
9. Return as Sales. Expect verified Cash, rejected UPI with reason and pending Online in booking and customer history. For this booking: verified **200**, value awaiting verification **800**, active receipts **300**, capacity for another receipt **700**. Rejected **300** remains historical and does not consume capacity. Do not call any of these recognized revenue/profit.
10. As Accounts A, open Invoices, prepare a **1,000** document from this booking; use valid issue/due dates. Submit for issue. The same creator/preparer must be unable to issue it. Sign in as independent Accounts B, issue it. Expect final document/history; receivables **800** (1,000 minus 200 verified). Draft/prepared documents must not inflate issued receivables. There is no legal tax/PDF/payment-delivery API.
11. As CEO, open `/live/dashboard`. Expect the existing dashboard UI, period filters and separate API-backed CRM counts versus DEMO workflow figures. This test booking contributes **1,000 booking value / 200 verified / 800 awaiting verification**; invoice receivable remains a different measure. Existing records and period filters affect global totals. Drill-down appears only for permitted destinations. No new financial HTTP endpoint should be called.
12. Refresh a protected page. Expect sign-in again because tokens are memory-only. Reauthenticate in the same organization, reopen the saved URL and verify unchanged IDs, notes, decisions and invoices. Local signout does not clear transactions. Switch to another organization: none of the first organization's local records should appear. Reopen its live UUID under tenant B: unavailable/forbidden, never a fallback snapshot.

## Negative, recovery and permission checks

13. Try blank names/responses/titles, invalid email/date, future interaction/payment date, follow-up before call, zero/negative/excess payment and missing digital reference. Expect associated validation and no saved mutation. Double-click Save/Submit; reuse a digital reference; try a second Accounts decision. Expect no duplicate action/history.
14. Create an existing customer with matching fictional contact first, then attempt conversion of another matching prospect. Expect selection/linking to the existing customer rather than another POST. Missing/wrong booking or conflicting customer link must block completion. Do not delete the original prospect/history.
15. Open one customer's editor in tab A. In tab B, sign in separately after its refresh if necessary and change notes; return to A, edit only phone, save. Expect newer notes retained: Network PATCH contains phone only. Explicitly clearing notes should still send the clear. Same-field simultaneous edits remain a backend conflict-management dependency.
16. Network failure: F12 → Network → Offline during a **read**. Expect visible API error/retry and no demo fallback pretending to be CRM. Reconnect/retry. Set `VITE_API_TIMEOUT_MS=1000` in CMD and restart Vite only if testing a controlled slow response; restore the normal value afterward. Timeout must show recovery guidance, not success. No real request failure was injected during this audit.
17. Uncertain POSTs require a controlled test server/proxy or fixture, not blind repeated live saves. If a customer/prospect creation fails after dispatch, expect Save disabled in that open editor with an explicit warning. Cancel refreshes the list/detail. Inspect actual records; if outcome is unclear ask Sarvesh before recreating. A temporarily missing row is not proof of rollback. Conversion additionally retains its creation intent across refresh. Automated tests simulate saved-then-500/abort/wrong-ID cases without Django.
18. As Sales, directly visit Accounts; expect restricted content. Sales/Accounts visiting `/live/dashboard` should return to their permitted homes. Operations/Admin should land at their respective workspaces; Admin does not acquire financial powers by title. Ask Sarvesh to change a disposable membership while a page is open, then use **Refresh access** or refocus. Expect current permissions to govern routes/actions; do not self-assign roles. Maker promotion to a reviewer must still not permit self-review (automated store coverage; manual backend role change is optional and owner-controlled).
19. To exercise expiry safely, keep a test session open beyond the existing access-token lifetime and trigger a read. Expect successful allowed refresh or sign-in if refresh expires; no automatic mutation replay. Stop Django during identity recheck: access should suspend with retry/local-signout, not grant stale actions. Local signout then Back must not restore protected data. Never share or edit JWTs to bypass checks.
20. Corrupt/blocked/quota storage is fixture-tested. Do not damage existing browser records. For optional manual recovery use an isolated disposable browser profile with fictional fixtures; invalid storage must show a controlled error and preserve its contents. Missing `randomUUID` must use secure randomness fallback; without secure randomness saving should show an error rather than weak IDs/blank screen. Existing error boundaries offer navigation/retry, not transaction rollback.
21. At a 390px viewport, test sidebar open/close, navigation, booking fields, long notes, detail links and scrollable tables. Use Tab/Shift+Tab/Enter/Space and check labels/errors/focus/loading. Check pointer cursors. Visit `/live/not-a-route`: expect not-found with a safe route. These browser/accessibility checks are required acceptance, not a claim from static markup tests.

## Troubleshooting and evidence to retain

- Connection refused: verify Django terminal/health, port 8000 and `VITE_API_BASE_URL`; restart Vite after environment changes. Port occupied: stop your own existing dev process or coordinate the intended port; keep one consistent origin.
- 401: sign in again; 403: check membership, role, permission and active CRM license with Sarvesh; 400: inspect safe field messages/relationship validity; 404: check exact ID and tenant. Do not solve access failures with superuser grants.
- CORS/host issue on a LAN address: use existing approved backend host/CORS configuration through Sarvesh. The backend remains read-only in this task. HTTPS/secure-browser capabilities can differ from LAN HTTP.
- Unexpected rendering/storage error: use the existing retry/navigation, record Console message without secrets and preserve storage. After any failed write inspect the actual record before resubmitting; a lost response is not rollback.
- Keep role, organization, route, expected/actual result and safe Network method/path/status for each failure. Remove tokens, passwords and personal data from screenshots/logs.

Classification: **LIVE-wired but runtime unverified** = auth/customers/prospects/CRM metrics; **DEMO** = calls/bookings/payments/reviews/invoices/receivables/local CEO financial projection; **PARTIAL** = conversion/customer history; **BLOCKED** = real financial APIs, atomic conversion, follow-up task completion and analytics reporting. No live end-to-end pass is claimed until these manual steps and backend contracts have been validated.
