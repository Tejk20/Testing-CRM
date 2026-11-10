# Snatcho Analytical CRM: Backend

Django + Django REST Framework + PostgreSQL. Multi-tenant SaaS (one database, `organization_id` on every business table).
This folder is separate from the Streamlit prototype in the repo root (`app.py`, `engine/`, `components/`, `database/`).

Architecture overview: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Run locally

```bash
cd backend
python -m venv .venv
source .venv/bin/activate              # Windows: .venv\Scripts\activate
pip install -r requirements/local.txt
cp .env.example .env                   # Windows: copy .env.example .env  (delete DATABASE_URL to use SQLite)
python manage.py migrate
python manage.py seed_plans
python manage.py createsuperuser       # Snatcho platform admin, log in at /admin/
python manage.py runserver
```

Or with Docker (Postgres + Redis + API + worker): `docker compose up --build`.

| URL | What |
|---|---|
| `/api/docs/` | Swagger documentation (for the frontend team) |
| `/api/schema/` | OpenAPI file |
| `/admin/` | Snatcho admin: organizations, plans, licenses, audit log |
| `/health/` | Is the server up |

`make run`, `make test`, `make lint`, `make migrations`, `make migrate` are shortcuts (see `Makefile`).

## Settings

| Module | Used for |
|---|---|
| `config.settings.local` | Developer machine (default for `manage.py`) |
| `config.settings.test` | Automated tests (default for `manage.py test`, and pytest) |
| `config.settings.production` | Live server. Needs `SECRET_KEY`, `ALLOWED_HOSTS`, `DATABASE_URL` from the environment |

## Folder map

| Path | Purpose |
|---|---|
| `config/` | Project wiring only: settings, `urls.py`, `api_v1.py` (all module URLs), Celery |
| `apps/core/` | Shared tools: company isolation, base models, error format, base viewset |
| **Platform layer** | |
| `apps/accounts/` | Users, login, tokens |
| `apps/organizations/` | Companies and memberships |
| `apps/rbac/` | Roles and permission matrix |
| `apps/audit/` | Audit log |
| `apps/licensing/` | Plans, licenses, seats, version entitlement |
| `apps/billing/` | Snatcho's own subscriptions, payment gateway, webhooks |
| **Business layer** | |
| `apps/customers/` `sales/` `orders/` `employees/` `tasks/` `vendors/` `finance/` `approvals/` `notifications/` | CRM and finance modules |
| **Integration layer** | |
| `apps/integrations/` | `api_keys/`, `analytics/` (Nihar), `automation/` (Tejas), `events/`, `webhooks/` |
| `tests/` | Cross-module tests, shared fixtures (`conftest.py`, `factories.py`) |
| `docs/` | Architecture, ER diagram, API contracts, roles, licensing, integration plan |
| `scripts/` | Container entrypoint and helpers |

## Standard layout of every app

```
models.py (or models/)   database tables
serializers.py           input and output shapes
views.py                 thin API views, no business logic
urls.py                  routes (listed in config/api_v1.py)
permissions.py           module-specific permission rules
services.py              business rules (writes)
selectors.py             complex queries (reads)
tasks.py                 background jobs (where needed)
admin.py
tests/                   test_models.py, test_services.py, test_api.py
```

## Adding code to a module

1. Write the model in `models.py`. Inherit `TenantModel` for anything a company owns.
2. Run `python manage.py makemigrations` then `python manage.py migrate`.
3. Write the serializer and a viewset inheriting `TenantModelViewSet` (set `model`, `serializer_class`, `rbac_resource`, `license_module`).
4. Register it in the app's `urls.py` router.
5. Add the permission to `apps/rbac/policy.py` and write tests.

## Rules

- Never write `queryset = Model.objects.all()` at class level. The tenant filter is applied per request.
- Restrict every foreign key in a serializer to the current company (see `apps/sales/serializers.py`).
- Finance records are never edited or deleted after posting. Correct them with reversal entries.
- Views stay thin. Business rules go in `services.py`, complex reads in `selectors.py`.
- One module never queries another module's tables directly. Call its service or selector.
- Never commit `.env`. Run `ruff check .` and `pytest` before pushing.

## Endpoints available now (`/api/v1/`)

`auth/register-organization/`, `auth/login/`, `auth/refresh/`, `auth/me/`, `customers/`, `customers/{id}/`, `leads/`, `leads/{id}/`
