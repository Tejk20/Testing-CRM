# Sprint 2 Phase 1 — integration branch testing

Branch: `integration/frontend-backend`. Scope: frontend only. Use fictional test organizations and records.

## Start the existing local setup (Windows CMD)

Use two **CMD** windows, not PowerShell. These commands use the existing backend environment/database; they do not install packages or run migrations.

Window 1 — Django:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\backend
call .venv\Scripts\activate.bat
set DJANGO_SETTINGS_MODULE=config.settings.local
python -B manage.py runserver 127.0.0.1:8000 --noreload
```

Both root and backend virtual-environment executables were present during implementation. If the backend environment lacks Django, or the existing database lacks tables, stop and ask Sarvesh to repair the existing setup. Do not run migrations as part of this phase.

Window 2 — React:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
set VITE_API_BASE_URL=http://127.0.0.1:8000
npm run dev -- --host 127.0.0.1
```

Use `http://127.0.0.1:5173` consistently. Changing between localhost/127.0.0.1 or ports changes the browser origin and its demo storage. If Vite selects another port, stop the conflicting frontend process and restart on 5173. No `.env` file edit is required.

Frontend checks, from a third CMD window if desired:

```cmd
cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend
npm test
npm run lint
npm run build
cd ..
git --no-pager status --short
```

Do **not** run `npm run test:django` for this phase: the existing harness applies migrations in its isolated database. It was not used in this implementation.

## URLs and roles

| URL | Access / expected behavior |
| --- | --- |
| http://127.0.0.1:8000/health/ | Backend health check |
| http://127.0.0.1:8000/admin/ | Existing Snatcho platform staff/superuser only |
| http://127.0.0.1:5173/connect/register | LIVE organization + CEO registration |
| http://127.0.0.1:5173/connect/login | LIVE sign-in; role comes from Django membership |
| http://127.0.0.1:5173/live/dashboard | CEO overview; other roles redirect to their permitted home |
| http://127.0.0.1:5173/live/sales | Sales/CEO; Admin can access live prospects but lacks demo deal permissions |
| http://127.0.0.1:5173/live/sales/leads | Requires prospect-read permission |
| http://127.0.0.1:5173/live/crm | All default roles can read customers; only permitted roles can create/edit |
| http://127.0.0.1:5173/live/crm/CUSTOMER_UUID | Replace CUSTOMER_UUID with an actual customer ID; tenant-scoped detail |
| http://127.0.0.1:5173/live/finance | Accounts/CEO payment-review demo |
| http://127.0.0.1:5173/live/operations | Operations/CEO identity workspace; fulfilment BLOCKED |
| http://127.0.0.1:5173/live/settings | Admin/CEO identity workspace; user administration BLOCKED |
| http://127.0.0.1:5173/dashboard | Separate SunRaj sample DEMO |

Normal login destinations: CEO → dashboard, Sales → sales, Accounts → finance, Operations → operations, Admin → settings. An explicitly requested protected URL is restored only if permitted; otherwise login uses the role home. A role lacking its normal home capability receives a permitted fallback. No role selector grants access.

## Prepare accounts and data using existing functionality

1. Register one **test** organization through `/connect/register`, or use a test organization supplied by Sarvesh. Choose your own strong password. Registration creates real Django records and a trial license; no email infrastructure is required. It creates a CEO membership, not independently verified ownership.
2. Ask an existing **platform administrator** to open `/admin/`. Under Users, add separate Sales, Accounts, Operations and Admin test users with individual passwords. Under Memberships, connect each user to the same test organization, choose the business role, and keep the membership active. Set names on the user profile if desired. Tenant users do not need `is_staff` or `is_superuser`. No tenant user-provisioning API exists.
3. A tenant Admin account cannot use the platform admin site merely because its membership role is Admin. If platform credentials are unavailable, those multi-role tests are **BLOCKED** until Sarvesh supplies accounts; do not use fake credentials or grant platform flags to business users.
4. Confirm the test organization's existing CRM license is active. Log in as Sales and create a fictional customer with company, phone, address and notes. Keep its UUID for direct-link tests.
5. For isolation, register a second test organization with a different CEO email. Existing global emails cannot self-register another organization. An existing platform administrator can also attach one user to multiple organizations through Memberships to test the actual organization-selection login response.

## Numbered browser checks

1. **Role homes — LIVE.** Sign in separately as each role from `/connect/login`, using local sign-out between users. Check the destinations in the table and sidebar permissions. No unrestricted role/company switcher should appear. Operations/Admin show honest backend-dependency panels, not invented work records.
2. **Customer details — LIVE.** As Sales, open CRM and click the customer name. Network should show `GET /api/v1/customers/{id}/`. Check all contact/company/GST/address/notes fields. Edit and save; expect PATCH to that detail route, updated details and a success notice.
3. **Read-only customers — LIVE.** As Accounts or Operations, open the same customer. Details are visible; create/edit controls are absent. A missing/cross-organization UUID shows “Customer unavailable” without another tenant's data.
4. **Prospect relationships — LIVE.** As Sales, create/edit a prospect. Select the real customer from “Customer (Django)”; page through customers if needed. Choose “Me” for Assigned to. Save and reopen: links must remain. Edit only the name and save: unchanged relationships are omitted from PATCH. Select “No linked customer” / “Unassigned” to clear them explicitly. Existing other assignees can be retained; selecting arbitrary employees is BLOCKED without a user-list API.
5. **Linked booking — DEMO with LIVE customer lookup.** In Sales, choose New booking → Link an existing Django customer. Select the same customer and enter a fictional booking amount of 1000. Save. Open its details and choose “Open linked live customer”: the actual Django profile should open. The booking itself must not POST to Django.
6. **Legacy/free-text booking — DEMO.** Existing saved free-text bookings must still open, with no customer link silently invented. New free-text bookings remain possible by explicitly choosing “Free-text demo customer.” Customer API failures never silently create a real customer or substitute a sample list.
7. **Financial workflow — DEMO.** For the fictional 1000 booking, record Cash 200, UPI 300 with a unique fictional digital reference, and Online 100 with a different fictional reference. Submit to Accounts once. Repeating submission must be disabled/rejected until another new receipt exists.
8. **Independent review — DEMO.** Sign in as the separate Accounts user. Approve Cash 200. Reject UPI 300: a non-blank reason is required. Leave Online 100 pending. Completed decisions must not offer another approve/reject action. These operations do not verify real funds.
9. **Sales/CEO status — DEMO.** Return as Sales: the booking shows verified/rejected/pending statuses and the Accounts reason. For this isolated booking, active receipts are 300 and remaining receipt balance is 700. CEO sees verified value 200 and outstanding awaiting verification 800; other existing bookings affect organization totals. Real CRM counts remain separate.
10. **Refresh — LIVE auth / DEMO persistence.** Reload a protected page. Because JWTs are memory-only, sign-in is required again; an allowed requested URL is restored. Sign back into the same organization/origin: saved demo bookings, customer IDs and decisions remain. No password/token should appear in localStorage.
11. **Permission change — LIVE.** In a separate platform-admin browser, change the Sales user's membership role to Accounts. In the app choose Refresh access, return to the tab, or wait up to one visible minute. Navigation updates; protected stale forms/data are discarded when permissions change. A now-forbidden Sales route shows Access restricted with a link to the new permitted workspace. A receipt that the same user recorded/submitted remains ineligible for self-review even after this role change. Restore the test role using platform administration when finished.
12. **Mobile.** At a 390px viewport, check login, sidebar drawer, customer details/edit, prospect relationships and booking form. Labels/errors must remain readable, buttons reachable and tables scroll inside their own region without whole-page horizontal overflow.

## Negative checks

- **Invalid input:** blank customer/prospect name, malformed email, excess field lengths, or more than two estimate/amount decimals must fail validation. Duplicate digital references, zero/negative/overpayment demo receipts must remain blocked.
- **Forbidden routes:** Sales opening `/live/finance` or Accounts opening `/live/sales/leads` must not expose records. Use an address-bar navigation, then authenticate again if reload cleared the session.
- **Tenant isolation:** in organization B, open organization A's customer UUID. Expect a Django 404/unavailable state. B's customer selector and demo store must not contain A's records. Memberships authorize organization access; URL/role query values do not.
- **Expired/revoked access:** deactivate a test membership in platform admin, then Refresh access. `/me/`/refresh cannot restore that membership; sign-in is required and the inactive membership must remain denied.
- **Network failure:** while signed in, use browser Network → Offline, then Refresh access. Protected content should hide behind a retry/sign-out state. Go Online and Try again. A failed resource request never displays a fake successful save or replaces live records with demo data.
- **Expired JWT:** with the default settings, leave a visible signed-in tab past the access-token lifetime (15 minutes), then refresh access/load a live list. Expect one rotating refresh plus `/me/` before safe GET retry. Mutations are never automatically replayed; if a save returns 401, sign in and inspect the record before retrying.
- **Open redirect:** a login return URL must be a known permitted `/live/` page. External URLs and unauthorized modules are not used as destinations. This is also covered by regression tests.

## Troubleshooting

Open F12 → Network and Console. Inspect the request URL, status and safe Django error response; never share tokens/passwords in reports. Django requests/errors appear in CMD window 1; Vite errors appear in window 2.

| Symptom | What to do |
| --- | --- |
| Django module missing / no database table | Existing backend setup is incomplete; ask Sarvesh. No migration or package installation was performed by this phase. |
| API origin missing / network refused | Check `/health/`, VITE_API_BASE_URL and Django terminal. Restart Vite after changing environment values. |
| CORS error | Use the same frontend origin; ask Sarvesh to allow it in the selected backend settings. This phase does not edit Django configuration. |
| 401 | Credentials, expired/revoked membership or session issue. Inspect login/me/refresh; sign in again when required. |
| 403 | Inspect permission versus license error. Refresh access; ask the platform administrator to verify the test membership/license. The frontend cannot grant access. |
| 400 relationship error | Customer/assignee is invalid, removed or outside the current tenant. Choose a returned customer, Me or Unassigned. |
| 404 customer | Wrong organization, missing/deleted record or incorrect UUID. No other tenant's customer is substituted. |
| Too many login attempts / 429 | Stop repeated attempts and wait for the backend's throttle window. |
| Customer list empty | Create a customer in the same organization with an authorized user; try another page only when available. |
| Demo records missing | Check browser origin and organization. Do not clear browser storage to fix an API problem. |
| Local workflow storage unavailable | Retry/allow browser storage. Incompatible saved data is not silently overwritten. |
| Admin/Operations functions absent | These APIs are BLOCKED dependencies, not failed frontend saves. |

## Classification and remaining dependencies

- **LIVE:** organization registration/login/me/JWT refresh; permission-aware navigation; customer list/retrieve/create/edit; supported prospect fields, customer linking, self/unassignment and preservation of existing relationships.
- **DEMO:** bookings with optional live-customer references, Cash/UPI/Online receipt recording, Accounts decisions/audit and CEO financial overview. IDs/name snapshots stay in the organization-scoped local store. Older records normalize a missing customerId to null without writing during read.
- **BLOCKED:** arbitrary employee selection, tenant user provisioning/activation/ownership management, persistent login/server logout, real deals/bookings/payments/invoices/receivables/financial history, operational fulfilment and financial analytics APIs. No endpoints or successful backend responses were invented.

Sarvesh: organization-user choices and provisioning/ownership/session contracts, plus future financial APIs. Nihar: authoritative financial definitions/output contracts. Existing independent-review and tenant checks remain mandatory when those services arrive.

Automated verification for this phase uses frontend unit/contract fixtures only. Live browser testing is intentionally left for your confirmation against the existing Django setup; backend code, data, environment and migrations were not changed or executed by the implementation.

## Automated results

Checked on `integration/frontend-backend`:

- `npm test`: 105 passed, 0 failed, 0 skipped, including 19 new Phase 1 regressions and the existing financial workflow tests.
- `npm run lint`: passed.
- `npm run build`: passed (TypeScript + Vite production build).
- `git diff --check`: passed. Working-tree changes are limited to the 29 frontend files listed below.
- Live Django/browser, multi-role and mobile checks above remain manual; unit fixtures do not prove a deployed API connection or browser layout.

## Modified files

Paths relative to frontend/:

- Auth/navigation: src/features/auth/live/{navigation.ts,LiveRoleWorkspacePage.tsx,LiveLoginPage.tsx,LiveWorkspacePage.tsx,RequireModuleAccess.tsx,SessionProvider.tsx,context.ts,session.ts}; src/app/router.tsx; src/layouts/Topbar.tsx.
- Records: src/features/records/{CustomerDetailPage.tsx,CustomerPicker.tsx,RecordsPage.tsx,fields.ts,service.ts}; src/lib/api/django.ts.
- Demo compatibility/linking: src/features/sales/workflow/{DemoWorkflowProvider.tsx,model.ts,schema.ts,store.ts,types.ts}; src/features/sales/workspace/{BookingForm.tsx,SalesWorkflow.tsx}.
- Tests: tests/phase1-integration.test.mjs; tests/django.test.mjs.
- Docs: README.md; docs/django-integration.md; docs/backend-api-dependencies.md; docs/integration-phase-1-testing.md.

Stop after Phase 1. Further work requires your testing confirmation.
