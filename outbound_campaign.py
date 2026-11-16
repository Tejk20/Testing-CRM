import logging
import os
import re
import sqlite3
import time
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable, Mapping
from urllib.parse import urlparse

import requests
from engine.automation_ledger import (
    FINAL_DELIVERY_STATES,
    NONFINAL_DELIVERY_STATES,
    claim_outbound_operation,
    ensure_automation_ledger,
    record_delivery_state,
    record_http_attempt,
    record_transient_failure,
)
from engine.email_templates import EMAIL_TEMPLATES, build_llm_context
from engine.llm_campaigns import LLMConfiguration, fallback_campaign_email

DB_PATH = str(Path(__file__).resolve().with_name("crm_database.db"))
WEBHOOK_TIMEOUT = 10
MAX_WEBHOOK_ATTEMPTS = 3

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CampaignResult:
    processed: int
    sent: int
    delivered: int
    awaiting_confirmation: int
    processing: int
    notices: tuple[str, ...]
    errors: tuple[str, ...]

    @property
    def failed(self) -> int:
        return self.processed - self.sent - self.awaiting_confirmation - self.processing


class CampaignConfigurationError(RuntimeError):
    pass


@dataclass(frozen=True)
class DeliveryAcknowledgement:
    state: str
    delivery_id: str | None = None
    error_code: str | None = None
    content_source: str | None = None

    @property
    def confirmed(self) -> bool:
        return self.state in FINAL_DELIVERY_STATES and self.delivery_id is not None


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


def _post_with_retries(
    webhook_url: str,
    payload: dict[str, object],
    *,
    api_key: str,
    max_attempts: int | None = None,
    request_timeout: int | None = None,
    on_http_attempt: Callable[[int], None] | None = None,
    on_transient_failure: Callable[[int, str], None] | None = None,
) -> requests.Response:
    response = None
    attempt_limit = MAX_WEBHOOK_ATTEMPTS if max_attempts is None else max_attempts
    for attempt in range(1, attempt_limit + 1):
        if on_http_attempt is not None:
            on_http_attempt(attempt)
        try:
            response = requests.post(
                webhook_url,
                json=payload,
                timeout=WEBHOOK_TIMEOUT if request_timeout is None else request_timeout,
                headers={"x-make-apikey": api_key},
                allow_redirects=False,
            )
        except requests.RequestException as exc:
            if attempt == attempt_limit:
                raise
            if on_transient_failure is not None:
                on_transient_failure(attempt, f"request_{type(exc).__name__.casefold()}")
            logger.warning(
                "Outbound webhook request failed (%s); retry %s/%s",
                type(exc).__name__,
                attempt,
                attempt_limit - 1,
            )
        else:
            if response.status_code < 500 and response.status_code != 429:
                return response
            if attempt == attempt_limit:
                return response
            if on_transient_failure is not None:
                on_transient_failure(attempt, f"http_{response.status_code}")
            logger.warning(
                "Outbound webhook returned HTTP %s; retry %s/%s",
                response.status_code,
                attempt,
                attempt_limit - 1,
            )

        time.sleep(0.25 * (2 ** (attempt - 1)))

    if response is None:
        raise RuntimeError("Outbound webhook retry loop ended without a response.")
    return response


def _classify_delivery_response(
    response: requests.Response,
    idempotency_key: str,
) -> DeliveryAcknowledgement:
    if response.status_code != 200:
        return DeliveryAcknowledgement("failed", error_code=f"http_{response.status_code}")
    try:
        result = response.json()
    except ValueError:
        return DeliveryAcknowledgement("failed", error_code="invalid_json_ack")
    if not isinstance(result, dict):
        return DeliveryAcknowledgement("failed", error_code="invalid_ack_shape")

    response_key = result.get("idempotency_key")
    if not isinstance(response_key, str) or response_key != idempotency_key:
        return DeliveryAcknowledgement("failed", error_code="correlation_mismatch")

    raw_status = result.get("status")
    if not isinstance(raw_status, str):
        return DeliveryAcknowledgement("failed", error_code="missing_delivery_status")
    status = raw_status.strip().casefold().replace("-", "_").replace(" ", "_")
    if status == "accepted":
        status = "provider_accepted"

    if status in FINAL_DELIVERY_STATES:
        delivery_id = result.get("delivery_id")
        if not isinstance(delivery_id, str) or not delivery_id.strip():
            return DeliveryAcknowledgement("failed", error_code="missing_delivery_id")
        source = result.get("content_source")
        return DeliveryAcknowledgement(
            status, delivery_id=delivery_id.strip(),
            content_source=source if source in {"openrouter", "template_fallback"} else None,
        )
    if status in NONFINAL_DELIVERY_STATES:
        return DeliveryAcknowledgement(status, error_code="awaiting_delivery_confirmation")
    if status in {"failed", "error"}:
        return DeliveryAcknowledgement("failed", error_code="make_reported_failure")
    return DeliveryAcknowledgement("failed", error_code="invalid_delivery_status")


def trigger_outbound_campaign(
    *,
    webhook_url: str | None,
    template_key: str = "travel_reengagement_v1",
    webhook_api_key: str | None = None,
    customer_ids: Iterable[int] | None = None,
    max_http_attempts: int | None = None,
    recipient_confirmed: bool = False,
    request_timeout: int | None = None,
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

    api_key = webhook_api_key or os.getenv("MAKE_OUTBOUND_WEBHOOK_API_KEY")
    if not api_key or not api_key.strip():
        raise CampaignConfigurationError("Set MAKE_OUTBOUND_WEBHOOK_API_KEY in secure configuration.")
    if (len(api_key) > 512 or api_key != api_key.strip()
            or any(ord(char) < 32 or ord(char) >= 127 for char in api_key)):
        raise CampaignConfigurationError(
            "Stored webhook authentication is malformed. Re-enter the existing webhook "
            "API key through secure configuration; no request was sent."
        )
    if urlparse(webhook_url).scheme != "https":
        raise CampaignConfigurationError("Webhook authentication requires HTTPS.")

    attempt_limit = MAX_WEBHOOK_ATTEMPTS if max_http_attempts is None else max_http_attempts
    if recipient_confirmed and attempt_limit != 1:
        raise CampaignConfigurationError("Confirmed customer sending requires exactly one HTTP attempt.")
    if request_timeout is not None and (type(request_timeout) is not int or not 1 <= request_timeout <= 180):
        raise CampaignConfigurationError("Invalid webhook timeout.")
    if type(attempt_limit) is not int or not 1 <= attempt_limit <= MAX_WEBHOOK_ATTEMPTS:
        raise CampaignConfigurationError("Invalid HTTP attempt limit.")
    selected_ids = None if customer_ids is None else tuple(customer_ids)
    if selected_ids is not None and (not selected_ids or any(type(i) is not int or i <= 0 for i in selected_ids)):
        raise CampaignConfigurationError("Select at least one valid customer ID.")

    with closing(sqlite3.connect(DB_PATH)) as conn:
        cursor = conn.cursor()
        _ensure_customer_table(cursor)
        ensure_automation_ledger(cursor)
        conn.commit()
        query = """
            SELECT customer_id, name, email, preferred_destination,
                   last_booking_date, loyalty_tier, interests
            FROM existing_customers
            WHERE email_sent_status = 'Pending'
        """
        if selected_ids is not None:
            query += " AND customer_id IN (" + ",".join("?" for _ in selected_ids) + ")"
        cursor.execute(query + " ORDER BY customer_id", selected_ids or ())
        customers = cursor.fetchall()

        sent = 0
        delivered = 0
        awaiting_confirmation = 0
        processing = 0
        notices: list[str] = []
        errors: list[str] = []

        for customer in customers:
            customer_id = customer[0]
            data = _customer_payload(customer)
            if not data["name"] or "@" not in data["email"]:
                error = f"Customer {customer_id}: name or recipient email is missing or invalid."
                logger.error("%s", error)
                errors.append(error)
                continue

            if recipient_confirmed:
                address = data["email"]
                domain = address.rsplit("@", 1)[-1].casefold()
                if (not re.fullmatch(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}", address)
                        or domain in {"example.com", "example.net", "example.org"}
                        or domain.endswith((".test", ".invalid", ".localhost", ".example"))):
                    errors.append(f"Customer {customer_id}: select a valid recipient address, not a reserved test address.")
                    continue

            idempotency_key = f"outbound-customer-{customer_id}"
            claim = claim_outbound_operation(
                conn,
                operation_key=idempotency_key,
                template_key=template_key,
            )
            if claim.reconcile_customer:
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
                    if claim.state == "delivered":
                        delivered += 1
                    logger.info(
                        "Reconciled confirmed outbound operation for customer %s",
                        customer_id,
                    )
                continue
            if not claim.may_dispatch:
                if claim.reason == "awaiting_delivery_confirmation":
                    awaiting_confirmation += 1
                    error = (
                        f"Customer {customer_id}: Make previously accepted the operation, "
                        "but final delivery confirmation is still pending."
                    )
                    if recipient_confirmed:
                        error = f"Customer {customer_id}: previous send outcome is unconfirmed; reconciliation is required before another request."
                elif claim.reason == "already_processing":
                    processing += 1
                    error = (
                        f"Customer {customer_id}: an outbound operation is already processing."
                    )
                else:
                    error = (
                        f"Customer {customer_id}: existing outbound operation cannot be "
                        "reused with this template."
                    )
                if claim.reason in {
                    "awaiting_delivery_confirmation",
                    "already_processing",
                }:
                    logger.info("%s", error)
                    notices.append(error)
                else:
                    logger.warning("%s", error)
                    errors.append(error)
                continue

            payload: dict[str, object] = {
                **data,
                "automation": {
                    "event": "outbound_campaign.requested",
                    "template_key": template_key,
                    "idempotency_key": idempotency_key,
                    "llm_context": build_llm_context(template_key, data),
                },
            }

            if recipient_confirmed:
                payload["automation"]["approval_scope"] = "selected_recipient"
                payload["automation"]["fallback_email_body"] = fallback_campaign_email(
                    customer=data, template_key=template_key,
                    configuration=LLMConfiguration(), failure_category="empty_live_provider_output",
                ).body

            try:
                response = _post_with_retries(
                    webhook_url,
                    payload,
                    api_key=api_key,
                    max_attempts=attempt_limit,
                    request_timeout=request_timeout,
                    on_http_attempt=lambda http_attempt: record_http_attempt(
                        conn,
                        operation_key=idempotency_key,
                        operation_attempt=claim.attempt_number,
                        http_attempt=http_attempt,
                    ),
                    on_transient_failure=lambda _http_attempt, error_code: record_transient_failure(
                        conn,
                        operation_key=idempotency_key,
                        operation_attempt=claim.attempt_number,
                        error_code=error_code,
                    ),
                )
            except requests.RequestException as exc:
                record_delivery_state(
                    conn,
                    operation_key=idempotency_key,
                    operation_attempt=claim.attempt_number,
                    state="provider_accepted" if recipient_confirmed else "failed",
                    error_code=f"request_{type(exc).__name__.casefold()}",
                )
                error = (
                    f"Customer {customer_id}: Make webhook request failed "
                    f"after {attempt_limit} attempts ({type(exc).__name__})."
                )
                logger.error("Outbound webhook failed for customer %s", customer_id)
                if recipient_confirmed:
                    awaiting_confirmation += 1
                    notices.append(f"Customer {customer_id}: send outcome is unconfirmed after a network error; no retry was made. Check Make execution history before any further send.")
                else:
                    errors.append(error)
                continue

            acknowledgement = _classify_delivery_response(response, idempotency_key)
            if (recipient_confirmed and not acknowledgement.confirmed
                    and acknowledgement.state == "failed"
                    and (200 <= response.status_code < 400 or response.status_code >= 500)):
                acknowledgement = DeliveryAcknowledgement(
                    "provider_accepted", error_code="unconfirmed_send_requires_reconciliation"
                )
            record_delivery_state(
                conn,
                operation_key=idempotency_key,
                operation_attempt=claim.attempt_number,
                state=acknowledgement.state,
                delivery_id=acknowledgement.delivery_id,
                error_code=acknowledgement.error_code,
            )
            if not acknowledgement.confirmed:
                if acknowledgement.state in NONFINAL_DELIVERY_STATES:
                    awaiting_confirmation += 1
                    error = (
                        f"Customer {customer_id}: Make reported "
                        f"{acknowledgement.state.replace('_', ' ')}; final delivery "
                        "confirmation is pending."
                    )
                    if acknowledgement.error_code == "unconfirmed_send_requires_reconciliation":
                        error = f"Customer {customer_id}: no valid final acknowledgement was received; send outcome is unconfirmed. Check Make execution history; another request is blocked."
                elif acknowledgement.error_code and acknowledgement.error_code.startswith("http_"):
                    error = (
                        f"Customer {customer_id}: Make returned HTTP "
                        f"{acknowledgement.error_code.removeprefix('http_')}; "
                        "delivery was not confirmed."
                    )
                else:
                    error = f"Customer {customer_id}: Make did not confirm delivery."
                if acknowledgement.state in NONFINAL_DELIVERY_STATES:
                    logger.info("%s", error)
                    notices.append(error)
                else:
                    logger.error("%s", error)
                    errors.append(error)
                continue

            if acknowledgement.content_source == "template_fallback":
                notices.append(f"Customer {customer_id}: sent using the profile-based template because OpenRouter returned no usable email body.")
            cursor.execute(
                """
                UPDATE existing_customers
                SET email_sent_status = 'Sent'
                WHERE customer_id = ? AND email_sent_status = 'Pending'
                """,
                (customer_id,),
            )
            conn.commit()
            customer_updated = cursor.rowcount == 1
            if customer_updated:
                sent += 1
                if acknowledgement.state == "delivered":
                    delivered += 1
                logger.info(
                    "Outbound campaign %s confirmation recorded for customer %s",
                    acknowledgement.state,
                    customer_id,
                )
            else:
                current_status = cursor.execute(
                    "SELECT email_sent_status FROM existing_customers WHERE customer_id = ?",
                    (customer_id,),
                ).fetchone()
                if current_status == ("Sent",):
                    sent += 1
                    if acknowledgement.state == "delivered":
                        delivered += 1
                    logger.info(
                        "Outbound campaign confirmation was already reconciled for customer %s",
                        customer_id,
                    )
                else:
                    error = (
                        f"Customer {customer_id}: Make confirmed the operation, but the "
                        "customer row changed before it could be reconciled."
                    )
                    logger.error("%s", error)
                    errors.append(error)

    return CampaignResult(
        processed=len(customers),
        sent=sent,
        delivered=delivered,
        awaiting_confirmation=awaiting_confirmation,
        processing=processing,
        notices=tuple(notices),
        errors=tuple(errors),
    )
