import logging
import sqlite3
import time
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Mapping

import requests
from engine.email_templates import EMAIL_TEMPLATES, build_llm_context

DB_PATH = str(Path(__file__).resolve().with_name("crm_database.db"))
WEBHOOK_TIMEOUT = 10
MAX_WEBHOOK_ATTEMPTS = 3

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CampaignResult:
    processed: int
    sent: int
    errors: tuple[str, ...]

    @property
    def failed(self) -> int:
        return self.processed - self.sent


class CampaignConfigurationError(RuntimeError):
    pass


def _ensure_customer_table(cursor: sqlite3.Cursor) -> None:
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS existing_customers (
            customer_id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            preferred_destination TEXT,
            last_booking_date TEXT,
            loyalty_tier TEXT,
            interests TEXT,
            email_sent_status TEXT DEFAULT 'Pending'
        )
    """)


def import_customers(records: Iterable[Mapping[str, str]]) -> tuple[int, int]:
    with closing(sqlite3.connect(DB_PATH)) as conn, conn:
        cursor = conn.cursor()
        _ensure_customer_table(cursor)
        inserted = 0
        received = 0
        for record in records:
            received += 1
            name = record.get("name", "").strip()
            email = record.get("email", "").strip()
            if not name or "@" not in email:
                raise ValueError(
                    f"Spreadsheet row {received + 1} needs a name and a valid email address."
                )
            cursor.execute(
                """
                INSERT INTO existing_customers (
                    name, email, preferred_destination, last_booking_date,
                    loyalty_tier, interests, email_sent_status
                )
                SELECT ?, ?, ?, ?, ?, ?, 'Pending'
                WHERE NOT EXISTS (
                    SELECT 1 FROM existing_customers
                    WHERE lower(trim(name)) = lower(trim(?))
                      AND lower(trim(email)) = lower(trim(?))
                )
                """,
                (
                    name,
                    email,
                    record.get("preferred_destination", "").strip(),
                    record.get("last_booking_date", "").strip(),
                    record.get("loyalty_tier", "").strip(),
                    record.get("interests", "").strip(),
                    name,
                    email,
                ),
            )
            inserted += cursor.rowcount
        return inserted, received - inserted


def _customer_payload(customer: tuple[object, ...]) -> dict[str, str]:
    _, name, email, destination, booking_date, loyalty_tier, interests = customer
    return {
        "name": str(name or "").strip(),
        "email": str(email or "").strip(),
        "preferred_destination": str(destination or "").strip(),
        "last_booking_date": str(booking_date or "").strip(),
        "loyalty_tier": str(loyalty_tier or "").strip(),
        "interests": str(interests or "").strip(),
    }


def _post_with_retries(webhook_url: str, payload: dict[str, object]) -> requests.Response:
    response = None
    for attempt in range(1, MAX_WEBHOOK_ATTEMPTS + 1):
        try:
            response = requests.post(
                webhook_url,
                json=payload,
                timeout=WEBHOOK_TIMEOUT,
            )
        except requests.RequestException as exc:
            if attempt == MAX_WEBHOOK_ATTEMPTS:
                raise
            logger.warning(
                "Outbound webhook request failed (%s); retry %s/%s",
                type(exc).__name__,
                attempt,
                MAX_WEBHOOK_ATTEMPTS - 1,
            )
        else:
            if response.status_code < 500 and response.status_code != 429:
                return response
            if attempt == MAX_WEBHOOK_ATTEMPTS:
                return response
            logger.warning(
                "Outbound webhook returned HTTP %s; retry %s/%s",
                response.status_code,
                attempt,
                MAX_WEBHOOK_ATTEMPTS - 1,
            )

        time.sleep(0.25 * (2 ** (attempt - 1)))

    if response is None:
        raise RuntimeError("Outbound webhook retry loop ended without a response.")
    return response


def _is_confirmed_send(response: requests.Response, idempotency_key: str) -> bool:
    if response.status_code != 200:
        return False
    try:
        result = response.json()
    except ValueError:
        return False
    return (
        isinstance(result, dict)
        and result.get("status") in {"sent", "delivered"}
        and result.get("idempotency_key") == idempotency_key
    )


def trigger_outbound_campaign(
    *,
    webhook_url: str | None,
    template_key: str = "travel_reengagement_v1",
) -> CampaignResult:
    if not webhook_url or not webhook_url.strip():
        raise CampaignConfigurationError(
            "The outbound Make.com webhook is not configured. Set "
            "MAKE_OUTBOUND_WEBHOOK_URL in the environment or Streamlit secrets."
        )
    if template_key not in EMAIL_TEMPLATES:
        raise CampaignConfigurationError(
            f"Unknown outbound email template: {template_key}"
        )

    with closing(sqlite3.connect(DB_PATH)) as conn:
        cursor = conn.cursor()
        _ensure_customer_table(cursor)
        cursor.execute("""
            SELECT customer_id, name, email, preferred_destination,
                   last_booking_date, loyalty_tier, interests
            FROM existing_customers
            WHERE email_sent_status = 'Pending'
            ORDER BY customer_id
        """)
        customers = cursor.fetchall()

        sent = 0
        errors: list[str] = []

        for customer in customers:
            customer_id = customer[0]
            data = _customer_payload(customer)
            if not data["name"] or "@" not in data["email"]:
                error = f"Customer {customer_id}: name or recipient email is missing or invalid."
                logger.error("%s", error)
                errors.append(error)
                continue

            idempotency_key = f"outbound-customer-{customer_id}"
            payload: dict[str, object] = {
                **data,
                "automation": {
                    "event": "outbound_campaign.requested",
                    "template_key": template_key,
                    "idempotency_key": idempotency_key,
                    "llm_context": build_llm_context(template_key, data),
                },
            }

            try:
                response = _post_with_retries(webhook_url, payload)
            except requests.RequestException as exc:
                error = (
                    f"Customer {customer_id}: Make webhook request failed "
                    f"after {MAX_WEBHOOK_ATTEMPTS} attempts ({type(exc).__name__})."
                )
                logger.error("Outbound webhook failed for customer %s", customer_id)
                errors.append(error)
                continue

            if not _is_confirmed_send(response, idempotency_key):
                if response.status_code == 200:
                    error = f"Customer {customer_id}: Make did not confirm delivery."
                else:
                    error = (
                        f"Customer {customer_id}: Make returned HTTP "
                        f"{response.status_code}; delivery was not confirmed."
                    )
                logger.error("%s", error)
                errors.append(error)
                continue

            cursor.execute(
                """
                UPDATE existing_customers
                SET email_sent_status = 'Sent'
                WHERE customer_id = ? AND email_sent_status = 'Pending'
                """,
                (customer_id,),
            )
            conn.commit()
            if cursor.rowcount == 1:
                sent += 1
                logger.info(
                    "Outbound campaign delivery confirmed for customer %s",
                    customer_id,
                )
            else:
                error = (
                    f"Customer {customer_id}: Make accepted the request, "
                    "but the database row was no longer Pending."
                )
                logger.error("%s", error)
                errors.append(error)

    return CampaignResult(
        processed=len(customers),
        sent=sent,
        errors=tuple(errors),
    )