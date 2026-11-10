# Snatcho Analytical CRM: Backend Architecture

One Django application with one PostgreSQL database, built as a multi-tenant SaaS.
Many companies use it at the same time, and each sees only its own data.
Everyone else (frontend, analytics, automation) talks to it only through the API.

## Architecture

```
 Frontend (Pranav, Atharv)   Analytics (Nihar)   Automation (Tejas)   Payment gateway   Snatcho admin
            │                       │                    │                   │                │
            └───────────────────────┴─────────┬──────────┴───────────────────┴────────────────┘
                                              │  HTTPS + token
                                              ▼
                                      ┌───────────────┐
                                      │   REST API    │   /api/v1/...   (Swagger: /api/docs/)
                                      └───────┬───────┘
                                              │
                        ┌─────────────────────▼─────────────────────┐
                        │        SECURITY CHECKS (every request)    │
                        │  1. Login token valid?                    │
                        │  2. Which company? (data isolation)       │
                        │  3. License valid, module included?       │
                        │  4. Role allowed?                         │
                        │  5. Data valid?                           │
                        └─────────────────────┬─────────────────────┘
                                              │
     ┌────────────────────────────────────────▼────────────────────────────────────────┐
     │ PLATFORM LAYER                                                                  │
     │ Accounts · Organizations · Roles & Permissions · Licensing · Billing · Audit log│
     ├─────────────────────────────────────────────────────────────────────────────────┤
     │ BUSINESS LAYER                                                                  │
     │ Customers · Leads & Deals · Orders & Bookings · Employees · Tasks · Vendors     │
     │ Finance (Invoices, Payments, Expenses, Refunds, Ledgers, Approvals)             │
     ├─────────────────────────────────────────────────────────────────────────────────┤
     │ INTEGRATION LAYER                                                               │
     │ Analytics read APIs · Event publisher · Action APIs                             │
     └────────────────────────────────────────┬────────────────────────────────────────┘
                                              │
                                              ▼
                              ┌───────────────────────────────┐
                              │  PostgreSQL (one database)    │
                              │  every row tagged with a      │
                              │  company (organization_id)    │
                              └───────────────────────────────┘
```

## Layers and modules

**Platform layer** (the SaaS foundation)
- **Accounts:** users, email login, tokens.
- **Organizations:** each customer business, its members and their roles.
- **Roles & Permissions:** CEO, Admin, Sales, Accounts, Operations.
- **Licensing:** plans, seats, included modules, validity date, upgrade entitlement (Tally-style).
- **Billing:** how Snatcho charges its customers (subscriptions, payments, renewals).
- **Audit log:** permanent record of important actions.

**Business layer** (what customers use daily)
- **Customers:** customer and company records.
- **Leads & Deals:** leads, sales pipelines, deals.
- **Orders & Bookings:** orders, bookings, line items.
- **Employees:** staff and departments.
- **Tasks:** tasks, appointments, follow-ups.
- **Vendors:** suppliers and vendor records.
- **Finance:** invoices, receipts, payments, expenses, refunds, ledgers, approvals, reconciliation.

**Integration layer**
- **Analytics read APIs:** read-only data for Nihar's engine.
- **Event publisher:** announces events such as `lead.created` or `invoice.overdue`.
- **Action APIs:** let automation create tasks, send reminders, and so on.

## How it works

Every request follows the same path: **identify the user → lock to their company → check license → check role → validate → save → write audit log → respond.**

- **Company isolation:** every business record carries the company's ID and is filtered automatically. Another company's record returns "not found".
- **Licensing:** `valid_until` is the right to use the product. `updates_until` is the right to get new versions.
- **Finance:** posted records are never edited or deleted. Corrections are made as reversal entries. Balances are calculated from the ledger.

## How it communicates with others

| Who | How | Direction |
|---|---|---|
| **Frontend** | REST APIs (JSON) with `Authorization: Bearer <token>`. Swagger docs, mock data until APIs are ready. | Frontend → Backend |
| **Analytics (Nihar)** | Read-only analytics APIs, one company at a time, own API key. Never writes to CRM tables. | Analytics → Backend |
| **Automation (Tejas)** | Backend sends **events**. Automation replies through **action APIs**. Own API key, every action audited. | Both ways |
| **Payment gateway (Razorpay)** | Backend creates payment orders. Gateway sends a **webhook** on success, which activates or renews the license. | Both ways |
| **Snatcho admin** | Admin dashboard for customers, plans and licenses. | Admin → Backend |

## Response format

```
Success: { "success": true,  "data": { ... } }
Error:   { "success": false, "error": { "code": "LICENSE_EXPIRED", "message": "...", "request_id": "..." } }
```

## Tech

Python · Django · Django REST Framework · PostgreSQL · JWT login (15 min access, 7 day refresh) · Swagger/OpenAPI · Docker · Redis job queue and Razorpay (planned).

## Status

- **Built and tested:** accounts, organizations, roles, company isolation, license check, audit log, error format, Swagger docs, Customers and Leads (sample module).
- **Planned:** billing and payments, deals, orders and bookings, employees, tasks, vendors, finance, integration APIs.
- **To agree with the team:** analytics endpoints and event names (Nihar, Tejas), plan prices (CEO).
