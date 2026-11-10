import logging
import sqlite3
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, Mapping

import requests

DB_PATH = str(Path(__file__).resolve().with_name("crm_database.db"))
WEBHOOK_TIMEOUT = 10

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


def trigger_outbound_campaign(*, webhook_url: str | None) -> CampaignResult:
    if not webhook_url or not webhook_url.strip():
        raise CampaignConfigurationError(
            "The outbound Make.com webhook is not configured. Set "
            "MAKE_OUTBOUND_WEBHOOK_URL in the environment or Streamlit secrets."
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

            try:
                response = requests.post(
                    webhook_url,
                    json=data,
                    timeout=WEBHOOK_TIMEOUT,
                )
            except requests.RequestException as exc:
                error = (
                    f"Customer {customer_id}: Make webhook request failed "
                    f"({type(exc).__name__}): {exc}"
                )
                logger.exception("Outbound webhook failed for customer %s", customer_id)
                errors.append(error)
                continue

            if response.status_code != 200:
                response_detail = response.text.strip()
                error = (
                    f"Customer {customer_id}: Make webhook returned HTTP "
                    f"{response.status_code}"
                    + (f": {response_detail}" if response_detail else ".")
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