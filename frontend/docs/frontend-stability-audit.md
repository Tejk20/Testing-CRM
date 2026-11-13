# Frontend stability and interaction audit — 13 November 2026

Branch: `integration/frontend-backend`. Frontend only. Existing Sprint 2 changes, the nine staged backend files and unfinished merge are preserved. No database/migration/backend execution is part of this work.

## Root cause and fix

`BookingForm.tsx`, `PaymentForm.tsx` and `InvoiceForms.tsx` called `crypto.randomUUID()` in React state initializers. The call runs during render. On ordinary LAN HTTP, the secure-context-only method can be absent; the uncaught TypeError aborted rendering. Localhost/loopback receives the browser's trustworthy-origin exception, explaining the different behavior.

Sources: [MDN randomUUID](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID), [secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts), [getRandomValues](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/getRandomValues). Native UUID generation requires a secure context; getRandomValues is available in insecure contexts in supporting browsers.

- `src/lib/browser/uuid.ts` prefers native UUID v4. If absent/blocked/invalid, it fills 16 bytes using Web Crypto, sets the UUID version/variant bits, and formats the UUID. It never uses Math.random, timestamps or counters for record IDs.
- `src/hooks/useRecordId.ts` creates a stable lazy ID provider. Secure entropy is requested on the first valid submission, never during render. Successful retries use the same ID for existing idempotency checks; a failed generator can be retried without caching a weak ID.
- Booking, payment and invoice forms use this provider. Editing an existing invoice does not need a fresh ID.
- Missing/blocked secure randomness raises a safe `SecureIdError`; existing form error handling displays it **before any new store mutation**. Existing IDs, references, storage key/version and records are unchanged.
- Other UUID calls in `scripts/verify-django.mjs` use Node's `node:crypto`, not browser crypto. That script was left unchanged and was not run because it performs migrations in its isolated harness.

## Other verified compatibility/interaction findings

| Area | Finding / action |
| --- | --- |
| Live auth/API cancellation | Direct AbortSignal.any and throwIfAborted assumptions could reject otherwise supported requests in browsers missing those newer methods. Shared helpers preserve caller/session cancellation and dispose fallback listeners. GET refresh, mutation no-replay and role revalidation rules are unchanged. |
| Workflow copies | Direct structuredClone dependency could make saved workflows unavailable in an older browser. Validated JSON snapshots/results now have a detached JSON-copy fallback; data is never repaired/deleted or rewritten on read. |
| Invoice history | Replaced findLast/at method assumptions with ordinary array operations; the same latest preparer and chronological checks remain. |
| Web Locks | Guarded optional locks/request access. The pre-existing local queue fallback remains when unavailable; rejected locks do not execute writes. No cross-tab transaction guarantee is invented for browsers without locks. |
| Render failures | There was no React error boundary. Root plus routed workspace/auth boundaries now show recovery UI; route changes recover failed screens without remounting healthy screens merely because a filter changed. |
| Diagnostics/recovery | Original exception/component stack logs are development-only; recovery text does not print raw errors. Retry remounts the failed screen. Live failures link back to live sign-in; demo failures explicitly link to the demo. No API failure silently becomes sample data. |
| Session snapshot rendering | Session external-store subscription now supplies the same stable snapshot for render-only tests, matching the workflow subscription. This does not add server-side authentication or change browser session persistence. |
| Cursors/semantics | Tailwind base rules cover enabled buttons, href links, selects, summaries, semantic buttons/tabs and button/checkbox/radio inputs. Disabled controls use not-allowed. Editable text controls keep normal text cursors. Placeholder notification/profile buttons are disabled rather than pretending to perform an action. |

Audited source areas: auth/session/routes, Sales forms/store, Accounts reviews/invoices/receivables, CEO selectors/charts, customer/lead services/forms, onboarding previews, shell/sidebar/topbar, shared forms and global styles. Existing API catches, loading/empty/error states, tenant gates and storage decoders are retained. Saved-data corruption remains an explicit unavailable/error state; no clearing, sample reseeding or data migration was introduced.

Error boundaries cover descendant rendering/lifecycle failures. Expected API/storage errors continue through their existing states; async/event failures still require explicit catches, which were reviewed. A boundary cannot fix a JS bundle failing to load or unsupported syntax before React starts. This audit is not a claim that every browser has been manually exercised.

## Changed files in this audit

All paths relative to frontend/:

- Secure IDs: `src/lib/browser/uuid.ts`, `src/hooks/useRecordId.ts`, `src/features/sales/workspace/{BookingForm.tsx,PaymentForm.tsx}`, `src/features/finance/invoices/InvoiceForms.tsx`, `src/features/sales/workflow/store.ts`.
- Cancellation: `src/lib/browser/abort.ts`, `src/lib/api/client.ts`, `src/features/auth/live/session.ts`, `src/features/auth/services/demoAuthService.ts`, `src/features/onboarding/services/demoOrganizationService.ts`, `src/features/onboarding/WorkspaceSelectionPage.tsx`, `src/features/dashboard/services/mockDashboardService.ts`, `src/features/dashboard/useCeoDashboard.ts`, `src/features/dashboard/live/crmMetrics.ts`.
- Stored JSON/optional locks/history: `src/lib/browser/data.ts`, `src/features/sales/workflow/{store.ts,DemoWorkflowProvider.tsx}`, `src/features/finance/invoices/model.ts`.
- Recovery/snapshot: `src/components/{ScreenErrorBoundary.tsx,RouteErrorBoundary.tsx}`, `src/main.tsx`, `src/layouts/{AppShell.tsx,AuthLayout.tsx}`, `src/features/auth/live/context.ts`.
- Interaction: `src/styles/globals.css`, `src/components/forms/SubmitButton.tsx`, `src/layouts/Topbar.tsx`.
- Tests/docs: `tests/browser-stability.test.mjs`, `tests/helpers/load-tsx.mjs`, `README.md`, `docs/frontend-stability-audit.md`.

No new package or dependency was installed. In-memory TSX render tests use Vite/React already installed in this project.

## Validation scope

The 14 new regressions cover native/fallback UUIDs and version/variant bits, missing/blocked randomness, lazy/stable IDs, no writes on entropy failure, rendering all three financial forms without crypto, older cancellation methods/sign-out, listener cleanup, missing structuredClone through booking→payment→invoice→CEO, optional/denied locks and safe recovery markup/reset. Existing authentication, tenant, API, workflow, invoice and KPI suites remain active.

The configured linter is **Oxlint**, run by `npm run lint`; ESLint is not configured and was not added. Production build includes TypeScript; standalone type validation also uses the installed local compiler. No Django harness or live backend request was run. Browser cursor/computed-style, focus, client boundary capture/retry and actual LAN acceptance remain manual checks below; render-only unit tests are not browser-layout proof.

## Manual startup — Windows CMD

Use the existing backend/test accounts. Do not migrate, install backend packages or alter the unfinished merge. If an existing server already runs, use it instead of starting another process on the same port.

For localhost, frontend CMD:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev -- --host 0.0.0.0
```

Open `http://localhost:5173` or `http://127.0.0.1:5173`. They have different browser storage origins; use one consistently for a set of records.

For another device on the same trusted LAN, run `ipconfig` in CMD and find the host PC's active Wi-Fi/Ethernet IPv4 address. In this example **replace 192.168.1.25 with that address**:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://192.168.1.25:8000
npm run dev -- --host 0.0.0.0
```

Restart the frontend after changing environment values. On the other device open `http://192.168.1.25:5173`; its API origin must be the host PC, not that device's localhost. Existing Django local settings allow all hosts/CORS. If Django needs to be started for these user-run checks, use a separate CMD window and the existing environment:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\backend
call .venv\Scripts\activate.bat
set DJANGO_SETTINGS_MODULE=config.settings.local
python -B manage.py runserver 0.0.0.0:8000 --noreload
```

These are manual commands, not actions performed by the implementation. Missing modules/tables/pending migrations are Sarvesh's setup dependency; stop instead of migrating. Localhost/LAN origins and different devices have separate demo storage: an empty LAN store does not mean localhost data was deleted. Use HTTPS for deployment; LAN HTTP does not encrypt credentials.

## Numbered localhost and LAN checks

Perform the same checks on each origin, with existing fictional test users/data. Use `/connect/login`, then Sales `/live/sales`, Accounts `/live/finance`, CEO `/live/dashboard`; public `/sales`, `/finance` and `/dashboard` samples remain separate.

1. Sign in as Sales, open New booking, select an allowed live customer or explicitly free-text demo customer, and enter a fictional service/amount/date. **Expected:** form renders and saves without a UUID TypeError on localhost and LAN. Existing rows remain visible on their original origin; no page-wide blank screen.
2. Record Cash/UPI/Online partial demo payments with unique fictional references and submit. **Expected:** existing validations/idempotency/role rules, pending queue and stable IDs remain. Invalid fields do not save.
3. As independent Accounts, approve/reject with a required rejection reason; prepare an invoice and have a different permitted reviewer issue it. **Expected:** forms render on both origins, histories persist and Sales/CEO status/balance calculations agree. This remains DEMO, not a live financial API.
4. Refresh and sign in again to the same tenant/origin. **Expected:** memory-only authentication behaves as before; saved demo bookings/payments/invoices survive. Do not clear storage or copy one origin's data over another.
5. Hover enabled buttons, sidebar links, Accounts tabs, filters, sortable headings, checkboxes/radios and real links. **Expected:** hand pointer. Hover disabled actions/placeholder icons: not-allowed. Type/select text in enabled inputs/textareas: normal text cursor/selection. Tab/Shift+Tab/Enter/Space and focus outlines must continue to work. Check a 390px layout as well.
6. Test live customer/lead create/edit/detail, login redirects, non-CEO access and a second organization. **Expected:** existing Django requests and guards are unchanged; failed live responses never show demo substitutes, and tenant data is isolated.
7. While signed in, use Network → Offline, then Refresh access. **Expected:** protected retry/sign-out state. Reconnect and retry; sign-out still cancels in-flight requests. Storage failure/corruption is covered with isolated automated fixtures; do not corrupt real browser records for this test.

### Optional capability/recovery checks in a disposable development tab

To simulate the reported LAN capability on localhost, use F12 Console:

```js
Object.defineProperty(window.crypto, 'randomUUID', { value: undefined, configurable: true })
```

Open/save a fictional booking, payment and invoice draft. **Expected:** secure getRandomValues fallback, no crash. To simulate no usable secure entropy in that same test tab:

```js
Object.defineProperty(window.crypto, 'getRandomValues', { value: undefined, configurable: true })
```

Open a new form and submit valid fictional values. **Expected:** clear secure-ID error, no new record and no overwritten data. Reading existing records still works. Reload to restore browser APIs; sign in again if needed. Never run these overrides in another product/tab.

To check actual render-boundary capture without adding a production crash route, use the public sample `/dashboard` in a separate disposable tab. In Console:

```js
window.__crmOriginalNumberFormat = Intl.NumberFormat
Intl.NumberFormat = function () { throw new Error('Manual render recovery check') }
```

Change the dashboard's business-vertical selection to trigger rendering. **Expected:** a recovery panel inside the shell; the sidebar remains usable and development Console retains the original error. Restore the API **before retrying**:

```js
Intl.NumberFormat = window.__crmOriginalNumberFormat
delete window.__crmOriginalNumberFormat
```

Choose Try this screen again, then navigate between modules. **Expected:** normal view returns, no organization data is cleared, and healthy route/filter changes retain normal behavior. Reload also restores the browser API if needed. These browser interactions are pending manual confirmation, not claimed as automated client-render tests.

## Troubleshooting and limits

- `crypto.randomUUID is not a function` after updating: check that Vite is serving this checkout and perform a normal page reload for current assets. Do not clear application storage.
- Controlled secure-ID error: browser secure randomness is absent/blocked; use a current browser and HTTPS/localhost. No weak-ID fallback is used.
- LAN cannot open Vite: check host IPv4, same network, server binding and Windows firewall policy. Do not disable the firewall globally. Existing security/network policy may require user-admin configuration.
- LAN API calls target 127.0.0.1: set VITE_API_BASE_URL to the host PC's reachable address and restart Vite. Check `/health/`, both terminals and F12 Network. HTTP errors remain live error states.
- A render error after a save may occur after the underlying operation succeeded. Inspect the record before retrying; boundaries never promise rollback or delete data.
- Web Locks can be unavailable on LAN HTTP. The existing per-store queue fallback works, but cross-tab atomic finance guarantees still require backend transactions. LocalStorage is a demo, not cross-device/server persistence.
- These changes do not promise obsolete browser engines, server-side app rendering, arbitrary JS syntax polyfills or recovery from failure to load the JS bundle itself. Modern React/Vite browser features, Fetch, typed arrays and AbortController are still required. Actual browser/OS acceptance remains pending.

Stop after this audit implementation. Do not stage/commit/push; wait for manual testing confirmation.

## Actual final results

| Check | Result |
| --- | --- |
| `npm test -- --test-reporter=spec` | **165 passed, 0 failed, 0 skipped**, including 14 new stability regressions and all 151 previous tests |
| `npm run lint` | Configured Oxlint passed without warnings; ESLint is not configured |
| `.\node_modules\.bin\tsc.cmd -b --pretty false` | Passed, exit 0 |
| `npm run build` | TypeScript + Vite production build passed, exit 0 |
| `git diff --check` | Passed; existing Windows LF/CRLF notices are not whitespace errors |
| Changes in this audit | 31 frontend files, with the full grouped manifest above; 74 frontend paths currently changed including the 53 earlier Sprint 2 paths |
| Protected content | SHA-256 manifest of all 390 tracked/non-ignored outside-frontend files unchanged |
| Git state | Raw index checksum, all index entries, nine staged backend changes and staged binary patch unchanged; HEAD/ORIG_HEAD/MERGE_HEAD/MERGE_MSG/MERGE_MODE unchanged |
| Stashes/database | All four stash refs plus reflog checksum and existing backend/db.sqlite3 checksum unchanged |
| Real browser acceptance | Localhost/LAN HTTP, computed cursors, keyboard/mobile and actual client error-boundary capture/retry remain pending manual confirmation |

Git checks used `--no-optional-locks` and command-local `-c core.fsmonitor=false` so verification does not refresh the index or change configuration. No migrations, backend requests/processes, dependency installs, stage/commit/push/merge/stash/reset or branch changes were performed. The intentional merge remains unfinished.
