# Analytical CRM frontend

Web client for Analytical CRM (Snatcho Labs). This folder is Stage 1 only: the project shell, design tokens, layout foundation, and placeholder routes.

The Streamlit prototype at the repository root is separate and is not used by this app.

## Stack

- React 19 and TypeScript (strict)
- Vite
- Tailwind CSS 4
- React Router
- Lucide React
- DM Sans, matching the existing prototype

Colour tokens come from the prototype: forest `#19351D`, canvas `#F7F8F4`, line `#E4E9E1`, accent `#F36B21`. Accent is used for marks. Text stays on the forest tones.

## Run locally

From `frontend/`:

```bash
npm install
npm run dev
```

The dev server starts at http://localhost:5173 and opens Dashboard.

```bash
npm run lint
npm run build
npm run preview
```

Copy `.env.example` to `.env.local` when you need to override the app name or point at an API origin.

## Layout

```
src/
  app/            router
  components/     small shared UI
  config/         environment and the route table
  features/       one folder per product module
  hooks/
  layouts/        shell, module links, page frame
  pages/          routes that are not a product module
  styles/         Tailwind entry and design tokens
```

`src/config/routes.ts` is the list of modules. Each feature page reads its own entry and renders `PageFrame`. Add the real screen in that feature folder when the module is built. Keep data access out of the page until a shared client exists.

The header link row is a route index so the placeholders can be opened. It is not the product navigation. Sidebar, role switching, search, and the account menu belong to a later stage.

## API

No requests are made in this stage. `VITE_API_BASE_URL` is read in `src/config/env.ts` and left unused on purpose. When the backend contract is ready, add one client under `src/lib/api/` that reads `env.apiBaseUrl`. Feature pages should call that client, not `fetch` directly. Do not put secrets in any `VITE_` variable.

## Out of scope for Stage 1

Authentication, dashboards, the full navigation shell, payments, and invented API endpoints.
