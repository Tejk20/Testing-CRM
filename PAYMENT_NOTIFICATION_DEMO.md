# Sales-to-Accounts local demo

Run `python demo_payment_notifications.py` from the repository root.
Run `python -m unittest tests.test_payment_notifications -v` for focused checks.

Four previews: payment due -> customer; submitted -> Accounts verification;
rejected -> Sales correction; approved -> Accounts invoice-preparation review.
The demo also proves restart-safe event deduplication, stale-event suppression,
and reminder cooldown. Every output is `dry_run_only`; there is no sender or API client.

This adapts Sarvesh's v1 envelope in the 12 November v0.2.1 follow-up and reuses
the existing workflow intent mappings and reminder timing planner. Supplied
Decimal balance fields are checked for consistency, never calculated from raw
payments. Customer reminders use `remaining_to_collect`, excluding pending
verification. Missing due dates or inconsistent snapshots fail closed.

SQLite persists only organization/event IDs, fingerprints, event-time watermarks,
notification counts, and intent metadata. It owns no payment balances or business
records. Conflicting event IDs fail; older events are suppressed; equal timestamps
with different event IDs require reconciliation. `payment.verified` updates the
ordering watermark but does not request an invoice. Local failures roll back
atomically, permitting safe reprocessing. There is no live-delivery retry worker.

All fixture data is synthetic. Due dates/balances are mocked because the supplied
backend documents mark those fields, routed APIs, event delivery, and invoice APIs
as pending. Live integration still needs authenticated ingress, staging/API
contracts, current authoritative snapshots, recipients, and approved delivery.
No verification, approval, invoice creation, or invoice numbering is performed.
Both existing Make campaign scenarios are outside this local payment workstream.
