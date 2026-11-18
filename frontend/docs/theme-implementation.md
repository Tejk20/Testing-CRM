# Light and dark theme implementation

16 November 2026 · `integration/frontend-backend`

## Delivered

- Shared Light/Dark toggle in the application topbar for CEO, Sales, Accounts, Operations and Admin, plus both live and preview account headers. Native button has `aria-pressed`, an accessible name, action tooltip, keyboard focus and a 44px target. On smaller screens the icon retains its accessible label.
- Existing forest/orange identity retained. Light-mode brand values stay unchanged; dark forest/status variants and canvas/surface/text/border/focus/overlay tokens are defined in `src/styles/globals.css`. No page layout or business calculation was redesigned.
- Shared tokens theme sidebar, topbar, account pages, Sales, Accounts, CEO, forms, tables, bar charts, status badges, notices, error states and the navigation dialog. Native controls use the resolved `color-scheme`; autofill, caret, placeholders, focus and primary-action hover colors are handled centrally.
- `text-on-brand` separates action labels from the `paper` surface token. The affected workspace files only change presentation classes. A dedicated overlay avoids turning the mobile backdrop pale when dark-mode body text becomes light.
- Synchronous **inline** `theme-bootstrap` runs in `index.html` before React/module styles. Critical document backgrounds and color schemes are included in the head; initialization requires no additional network request. The bootstrap and runtime resolution/key are checked together by regression tests. Actual first-paint behavior still needs browser acceptance.

## Preference, isolation and failure handling

`src/lib/theme/store.ts` reads/writes only **`analytical-crm:theme`**, accepting `light` or `dark`. The choice is browser-origin-wide across roles/organizations; it is a visual preference, not an organization record or authenticated user setting. No auth tokens, permission changes or financial data are stored by this feature.

With no valid saved choice, the current system color preference applies and follows system changes. A toggle creates an explicit preference that overrides subsequent system changes. Same-origin tabs synchronize preference changes through storage events. No System-reset UI was requested; fresh profiles without a saved choice follow their system setting.

Missing/blocked storage and unavailable `matchMedia` are safe: light is the final fallback, and toggling still changes the current tab. Failed persistence shows a short notice instead of claiming the choice was saved. Listeners are shared and removed when unused, including the older media-query listener fallback. Preference updates repaint CSS and update the toggle without rerendering dashboard data through a new application-wide context.

Existing organization demo storage, sidebar preference, session/RBAC, APIs, record identities, financial store, KPI calculations, chart scales and CEO layout are preserved. No dependencies were added. No browser storage was cleared or existing transactions deleted.

## Validation

| Check | Result |
| --- | --- |
| `npm test` | PASS: **246 tests**, 0 failures, 0 skipped; all previous 231 retained, 15 focused theme tests added. |
| `npm run lint` | PASS: configured **Oxlint**, not ESLint. |
| `.\node_modules\.bin\tsc.cmd -b --pretty false` | PASS. |
| `npm run build` | PASS: TypeScript + Vite production build. |
| Theme token checks | Body/secondary/muted/status/action text checked at 4.5:1; focus/control/selected forest at 3:1 on canvas/paper; composited error/success/attention notice checks included. This is token-level evidence, not full accessibility certification. |
| Existing workflow regressions | Passed: roles/navigation, CRM adapters, conversion, local Sales → Accounts → CEO and financial selectors. No live Django end-to-end claim. |

Theme tests cover bootstrap precedence and failures, inline ordering/critical backgrounds, initial/runtime agreement, system preference, persistence/reload, cross-tab events, storage failure, listener cleanup, accessible account/role topbars and unchanged chart values/markup. Built HTML/CSS were inspected for the pre-module bootstrap, dark token overrides and variable-based surfaces/action text.

**Browser verification was blocked.** The in-app browser timed out reaching localhost; the Windows browser automation tool stopped because it could not determine the active browser URL reliably. Further UI automation was stopped. A command-line localhost HTTP request was also blocked/timed out in this environment. No dashboard screenshots, mobile visual acceptance, real first-paint/no-flash observation or authenticated role browser checks are claimed. The temporary Vite process started for this attempt was stopped.

## Manual acceptance

1. Windows CMD: `cd /d C:\Users\visha\OneDrive\Desktop\Snatcho\Analytical-CRM\frontend`, then `npm run dev -- --host 127.0.0.1 --strictPort`. Open `http://127.0.0.1:5173/dashboard` and `http://127.0.0.1:5173/connect/login`. Django is not needed for the public dashboard/account-page appearance; authenticated workspaces require your existing backend/accounts.
2. Toggle the sun/moon button in the topbar. Expect consistent surfaces/text, readable action labels, badges, notices, chart labels/bars and unchanged dashboard values/layout. Switch back to Light and compare.
3. Select Dark, refresh and directly reopen `/connect/login`, `/register` and `/dashboard`. Expect Dark retained from the initial document; no white/light content flash. Repeat with saved Light while the system is Dark. Try a throttled connection and production preview as well.
4. In a fresh disposable browser profile with no saved preference, compare Light/Dark system settings. Expect the app to follow the system until its toggle is used. Do not clear any existing organization/browser records to run this check.
5. Open two tabs at the **same origin**. Toggle in one and confirm both update without reloading records. Different hosts, ports or profiles intentionally have separate preferences/storage.
6. With existing permitted users inspect `/live/sales`, `/live/sales/prospects`, `/live/sales/bookings`, customer details, `/live/finance?view=payments`, `?view=invoices`, `?view=receivables` and CEO `/live/dashboard`. The theme control must remain available in every role topbar; routes and actions must retain existing permissions. Confirm form input/validation, empty/loading/error states, tables, review details and notifications/notices in each mode. Do not create real payments just to inspect styling.
7. At a 390px viewport check account-header fit, topbar actions, mobile drawer/backdrop, scrollable tables and form controls. Use Tab/Shift+Tab/Enter/Space; confirm focus is visible and labels/tooltips/pressed state are meaningful. Verify ordinary hover, error/success notices and native selects/date controls.
8. In a disposable profile or controlled test harness, block browser storage and toggle: expect an immediate palette change plus a persistence notice, with no crash. Missing media-query support must fall back safely. Existing business records must remain intact.

## Exact files changed in this theme pass

The repository already contained uncommitted frontend work. This list is relative to the inspected start of this task, not all changes against HEAD. Paths are relative to `frontend/`.

Final hash comparison found **25 changed frontend files, no removed baseline files**, and no changes to the 390 tracked/unignored files outside `frontend/`. HEAD, raw index/staged patch, stash references and the existing database hash are unchanged. The CEO feature and shared financial-workflow files are byte-for-byte unchanged from the start of this theme pass. `git diff --check` passed with existing line-ending conversion notices only.

- `docs/theme-implementation.md`
- `index.html`
- `src/components/ScreenErrorBoundary.tsx`
- `src/components/ThemeToggle.tsx`
- `src/components/forms/FormField.tsx`
- `src/components/forms/SubmitButton.tsx`
- `src/features/auth/AuthReceipt.tsx`
- `src/features/auth/live/LiveRegisterPage.tsx`
- `src/features/finance/AccountsVerificationWorkspace.tsx`
- `src/features/finance/ReceivablesWorkspace.tsx`
- `src/features/finance/invoices/InvoicesWorkspace.tsx`
- `src/features/onboarding/OrganizationOnboardingPage.tsx`
- `src/features/onboarding/WorkspaceSelectionPage.tsx`
- `src/features/records/RecordsPage.tsx`
- `src/features/sales/prospects/Interactions.tsx`
- `src/features/sales/prospects/ProspectDetailPage.tsx`
- `src/features/sales/workspace/BookingCreatePage.tsx`
- `src/features/sales/workspace/SalesWorkflow.tsx`
- `src/features/sales/workspace/SalesWorkspacePage.tsx`
- `src/layouts/AuthLayout.tsx`
- `src/layouts/Sidebar.tsx`
- `src/layouts/Topbar.tsx`
- `src/lib/theme/store.ts`
- `src/styles/globals.css`
- `tests/theme.test.mjs`

Stop for manual verification. No staging, commit, push, branch switch, merge, stash or backend/database operation.
