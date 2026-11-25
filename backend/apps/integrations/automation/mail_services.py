"""Per-user Gmail lifecycle. External sends are disabled unless explicitly configured."""
import base64
from datetime import timedelta
from email.message import EmailMessage
from email.policy import SMTP
from email.utils import parseaddr
import hashlib
import re
import secrets
from urllib.parse import urlencode, urlparse

from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import APIException, NotFound, ValidationError

from apps.core.exceptions import Conflict
from apps.integrations.models import AutomationMailbox, MailDelivery, MailDraft, MailMessage, MailOAuthAttempt

from .gmail_provider import GmailProvider, ProviderError, SCOPES, message_payload, received_time
from .mail_crypto import MailConfigurationError, cipher, decrypt, encrypt, setting
from .services import verified_membership


class MailProviderUnavailable(APIException):
    status_code = 502
    default_detail = "The mailbox provider could not complete this operation. No automatic retry was made."
    default_code = "mail_provider_unavailable"


def enabled(name):
    return str(setting(name, "false")).lower() in {"1", "true"}


def oauth_configuration():
    cipher()
    redirect = setting("AUTOMATION_GMAIL_REDIRECT_URI")
    uri = urlparse(redirect)
    if (not enabled("AUTOMATION_GMAIL_ENABLED")
            or not setting("AUTOMATION_GMAIL_CLIENT_ID") or not setting("AUTOMATION_GMAIL_CLIENT_SECRET")
            or uri.username or uri.password or uri.query or uri.fragment
            or not (uri.scheme == "https" or (uri.scheme == "http" and uri.hostname in {"localhost", "127.0.0.1"}))
            or uri.path != "/automation/oauth/callback"):
        raise MailConfigurationError()
    return redirect


def sealed(owner, payload):
    return encrypt({"organization_id": str(owner.organization_id), "user_id": str(owner.user_id), "payload": payload})


def opened(owner, value):
    data = decrypt(value)
    if data.get("organization_id") != str(owner.organization_id) or data.get("user_id") != str(owner.user_id):
        raise MailConfigurationError()
    return data["payload"]


def owned_mailbox(membership, *, create=False, connected=False):
    member = verified_membership(membership)
    values = {"organization_id": member.organization_id, "user_id": member.user_id}
    mailbox = AutomationMailbox.objects.get_or_create(**values)[0] if create else AutomationMailbox.objects.filter(**values).first()
    if connected and (mailbox is None or mailbox.status != "connected"):
        raise ValidationError("Connect your own Gmail mailbox first.")
    return member, mailbox


def daily_send_limit():
    try:
        value = int(setting("AUTOMATION_GMAIL_DAILY_LIMIT", "20"))
        if not 1 <= value <= 100:
            raise ValueError()
        return value
    except (TypeError, ValueError):
        raise MailConfigurationError() from None


def send_quota(mailbox):
    limit = daily_send_limit()
    rows = mailbox.deliveries.filter(created_at__gte=timezone.now() - timedelta(days=1)).order_by("created_at", "id") if mailbox else None
    used = rows.count() if rows is not None else 0
    available_at = rows[used - limit].created_at + timedelta(days=1) if used >= limit else None
    return {"limit": limit, "used": used, "remaining": max(0, limit - used), "next_available_at": available_at}


def status(membership):
    member, mailbox = owned_mailbox(membership)
    try:
        oauth_configuration()
        ready = True
    except MailConfigurationError:
        ready = False
    connected = mailbox is not None and mailbox.status == "connected"
    quota = send_quota(mailbox)
    address = opened(mailbox, mailbox.identity_ciphertext)["email"] if connected else None
    return {"user_id": str(member.user_id), "organization_id": str(member.organization_id),
            "connected": connected, "address": address, "configuration_ready": ready,
            "status": mailbox.status if mailbox else "disconnected",
            "sync_enabled": connected and ready,
            "send_enabled": connected and ready and enabled("AUTOMATION_GMAIL_ENABLE_SEND") and quota["remaining"] > 0
                            and (enabled("AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT")
                                 or bool(setting("AUTOMATION_GMAIL_APPROVED_RECIPIENTS"))),
            "recipient_mode": "any_valid_address" if enabled("AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT") else "allowlist",
            "send_quota": quota,
            "last_synced_at": mailbox.last_synced_at if mailbox else None,
            "reason": "" if ready else "Google OAuth and encrypted storage require administrator setup."}


def begin_oauth(membership):
    member = verified_membership(membership)
    redirect = oauth_configuration()
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(64)
    now = timezone.now()
    with transaction.atomic():
        MailOAuthAttempt.objects.filter(user_id=member.user_id, organization_id=member.organization_id,
                                        consumed_at__isnull=True).update(consumed_at=now)
        attempt = MailOAuthAttempt(organization_id=member.organization_id, user_id=member.user_id,
                                  state_digest=hashlib.sha256(state.encode()).hexdigest(),
                                  expires_at=now + timedelta(minutes=10))
        attempt.verifier_ciphertext = sealed(attempt, {"verifier": verifier})
        attempt.save()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": setting("AUTOMATION_GMAIL_CLIENT_ID"), "redirect_uri": redirect,
        "response_type": "code", "scope": " ".join(sorted(SCOPES)), "state": state,
        "access_type": "offline", "prompt": "consent", "code_challenge": challenge,
        "code_challenge_method": "S256", "login_hint": member.user.email,
    })
    return {"authorization_url": url, "state": state, "expires_at": attempt.expires_at}


def complete_oauth(membership, *, state, code):
    member = verified_membership(membership)
    redirect = oauth_configuration()
    digest = hashlib.sha256(state.encode()).hexdigest()
    now = timezone.now()
    with transaction.atomic():
        attempt = MailOAuthAttempt.objects.filter(state_digest=digest, user_id=member.user_id,
            organization_id=member.organization_id, consumed_at__isnull=True, expires_at__gt=now).first()
        if attempt is None:
            raise ValidationError("Authorization expired or was already used. Start a new connection.")
        if not MailOAuthAttempt.objects.filter(pk=attempt.pk, consumed_at__isnull=True).update(consumed_at=now):
            raise Conflict("Authorization was already consumed.")
        verifier = opened(attempt, attempt.verifier_ciphertext)["verifier"]
    provider = GmailProvider()
    try:
        tokens = provider.exchange(code, verifier, redirect)
        if not SCOPES <= set(tokens.get("scope", "").split()) or not tokens.get("refresh_token"):
            raise ValidationError("Grant Gmail read/send access and offline consent before connecting.")
        profile = provider.profile(tokens["access_token"])
        if profile.get("emailAddress", "").casefold() != member.user.email.casefold():
            raise ValidationError("Connect the Google mailbox matching your signed-in CRM email.")
        token_data = token_payload(tokens)
    except (ProviderError, KeyError, ValueError, TypeError):
        raise MailProviderUnavailable() from None
    with transaction.atomic():
        mailbox, _ = AutomationMailbox.objects.select_for_update().get_or_create(
            organization_id=member.organization_id, user_id=member.user_id)
        if mailbox.deliveries.filter(state="processing").exists():
            raise Conflict("A send is processing. Reconcile it before reconnecting.")
        mailbox.tokens_ciphertext = sealed(mailbox, token_data)
        mailbox.identity_ciphertext = sealed(mailbox, {"email": profile["emailAddress"]})
        mailbox.status = "connected"
        mailbox.generation += 1
        mailbox.sync_until = mailbox.refresh_until = None
        mailbox.save()
    return status(member)


def token_payload(tokens, previous=None):
    token = tokens["access_token"]
    seconds = int(tokens.get("expires_in", 3600))
    if not isinstance(token, str) or not token or not 0 < seconds <= 86400:
        raise ValueError("Invalid token response")
    return {"access_token": token, "refresh_token": tokens.get("refresh_token") or (previous or {}).get("refresh_token"),
            "expires_at": (timezone.now() + timedelta(seconds=seconds)).isoformat()}


def access_token(mailbox):
    oauth_configuration()
    data = opened(mailbox, mailbox.tokens_ciphertext)
    expires = parse_datetime(data["expires_at"])
    if expires and expires > timezone.now() + timedelta(seconds=60):
        return data["access_token"]
    now = timezone.now()
    lease = now + timedelta(seconds=45)
    locked = AutomationMailbox.objects.filter(pk=mailbox.pk, status="connected", generation=mailbox.generation).filter(
        Q(refresh_until__isnull=True) | Q(refresh_until__lt=now)).update(refresh_until=lease)
    if not locked:
        raise Conflict("Mailbox authorization is refreshing. Try again later.")
    try:
        tokens = token_payload(GmailProvider().refresh(data["refresh_token"]), data)
        changed = AutomationMailbox.objects.filter(pk=mailbox.pk, status="connected", generation=mailbox.generation, refresh_until=lease).update(
            tokens_ciphertext=sealed(mailbox, tokens), refresh_until=None)
        if not changed:
            raise Conflict("Mailbox connection changed.")
        return tokens["access_token"]
    except ProviderError as exc:
        if exc.status in {400, 401, 403}:
            AutomationMailbox.objects.filter(pk=mailbox.pk, generation=mailbox.generation).update(status="reauth_required")
        raise MailProviderUnavailable() from None
    except (KeyError, ValueError, TypeError):
        raise MailProviderUnavailable() from None
    finally:
        AutomationMailbox.objects.filter(pk=mailbox.pk, generation=mailbox.generation, refresh_until=lease).update(refresh_until=None)


def disconnect(membership):
    member, mailbox = owned_mailbox(membership)
    if mailbox:
        mark_stale(mailbox)
        with transaction.atomic():
            mailbox = AutomationMailbox.objects.select_for_update().get(pk=mailbox.pk)
            if mailbox.deliveries.filter(state="processing").exists():
                raise Conflict("A send is processing. Wait or reconcile its outcome before disconnecting.")
            mailbox.drafts.all().delete()
            mailbox.messages.all().delete()
            mailbox.tokens_ciphertext = mailbox.identity_ciphertext = mailbox.history_id = ""
            mailbox.status = "disconnected"
            mailbox.generation += 1
            mailbox.sync_until = mailbox.refresh_until = None
            mailbox.last_synced_at = None
            mailbox.save()
    MailOAuthAttempt.objects.filter(organization_id=member.organization_id, user_id=member.user_id,
                                    consumed_at__isnull=True).update(consumed_at=timezone.now())
    return status(member)


def sync(membership, *, full=False):
    member, mailbox = owned_mailbox(membership, connected=True)
    now, lease = timezone.now(), timezone.now() + timedelta(minutes=5)
    locked = AutomationMailbox.objects.filter(pk=mailbox.pk, generation=mailbox.generation, status="connected").filter(
        Q(sync_until__isnull=True) | Q(sync_until__lt=now)).update(sync_until=lease)
    if not locked:
        raise Conflict("Mailbox synchronization is already running.")
    provider = GmailProvider()
    try:
        token = access_token(mailbox)
        ids = set()
        if full or not mailbox.history_id:
            cursor = provider.profile(token)["historyId"]
            ids = {m["id"] for m in provider.initial_messages(token).get("messages", [])}
        else:
            page = None
            for _ in range(10):
                batch = provider.history(token, mailbox.history_id, page)
                for entry in batch.get("history", []):
                    ids.update(m["id"] for m in entry.get("messages", []))
                    for key in ("messagesAdded", "messagesDeleted", "labelsAdded", "labelsRemoved"):
                        ids.update(m["message"]["id"] for m in entry.get(key, []))
                cursor, page = batch["historyId"], batch.get("nextPageToken")
                if len(ids) > 200:
                    raise ProviderError("sync_backlog_requires_full_refresh")
                if not page:
                    break
            if page:
                raise ProviderError("sync_backlog_requires_full_refresh")
        messages = []
        for message_id in ids:
            try:
                raw = provider.message(token, message_id)
                if raw.get("id") != message_id:
                    raise ProviderError("invalid_message")
                messages.append((message_id, raw, message_payload(raw), received_time(raw)))
            except ProviderError as exc:
                if exc.status == 404:
                    messages.append((message_id, None, None, None))
                else:
                    raise
        with transaction.atomic():
            current = AutomationMailbox.objects.select_for_update().get(pk=mailbox.pk)
            if current.generation != mailbox.generation or current.status != "connected" or current.sync_until != lease or lease <= timezone.now():
                raise Conflict("Mailbox connection or synchronization lease changed.")
            if full:
                current.messages.all().delete()
            for message_id, raw, payload, received in messages:
                if raw is None:
                    MailMessage.objects.filter(mailbox=current, provider_id=message_id).update(deleted=True)
                else:
                    labels = raw.get("labelIds", [])
                    MailMessage.objects.update_or_create(mailbox=current, provider_id=message_id, defaults={
                        "thread_id": raw.get("threadId", ""), "payload_ciphertext": sealed(current, payload),
                        "received_at": received, "labels": labels, "in_inbox": "INBOX" in labels, "deleted": False,
                    })
            current.history_id, current.last_synced_at, current.sync_until = str(cursor), timezone.now(), None
            current.save(update_fields=["history_id", "last_synced_at", "sync_until", "updated_at"])
        return {"updated": len(messages), "last_synced_at": current.last_synced_at, "scope": "recent_50_inbox_then_incremental"}
    except ProviderError as exc:
        if exc.status == 404:
            raise ValidationError("Gmail history expired. Request a full refresh of the recent inbox.") from None
        raise MailProviderUnavailable() from None
    except (KeyError, TypeError, ValueError):
        raise MailProviderUnavailable() from None
    finally:
        AutomationMailbox.objects.filter(pk=mailbox.pk, sync_until=lease).update(sync_until=None)


def messages(membership, *, offset=0, limit=50):
    _, mailbox = owned_mailbox(membership)
    if not mailbox:
        return {"items": [], "count": 0, "connected": False}
    rows = mailbox.messages.filter(deleted=False, in_inbox=True).order_by("-received_at", "-id")
    return {"items": [{"id": str(row.id), "received_at": row.received_at,
                       "subject": opened(mailbox, row.payload_ciphertext)["subject"],
                       "from": opened(mailbox, row.payload_ciphertext)["from"],
                       "read": row.read_at is not None} for row in rows[offset:offset + limit]],
            "count": rows.count(), "connected": mailbox.status == "connected"}


def message_detail(membership, message_id):
    _, mailbox = owned_mailbox(membership)
    row = MailMessage.objects.filter(mailbox=mailbox, pk=message_id, deleted=False).first() if mailbox else None
    if row is None:
        raise NotFound("Message not found.")
    return {"id": str(row.id), "thread_id": row.thread_id, "received_at": row.received_at,
            "read": row.read_at is not None, **opened(mailbox, row.payload_ciphertext)}


def mark_read(membership, message_id):
    _, mailbox = owned_mailbox(membership)
    updated = MailMessage.objects.filter(mailbox=mailbox, pk=message_id, deleted=False).update(read_at=timezone.now()) if mailbox else 0
    if not updated:
        raise NotFound("Message not found.")
    return {"read": True, "scope": "crm_only"}


def create_draft(membership, *, to="", subject="", body, reply_to_id=None):
    cipher()
    _, mailbox = owned_mailbox(membership, create=True)
    parent = None
    if reply_to_id:
        parent = MailMessage.objects.filter(mailbox=mailbox, pk=reply_to_id, deleted=False).first()
        if not parent:
            raise NotFound("Message not found.")
        original = opened(mailbox, parent.payload_ciphertext)
        to = original["reply_address"]
        subject = original["subject"]
        if not subject.casefold().startswith("re:"):
            subject = "Re: " + subject
    from django.core.exceptions import ValidationError as DjangoValidationError
    from django.core.validators import validate_email
    try:
        validate_email(to)
    except DjangoValidationError:
        raise ValidationError({"to": "Provide one valid recipient."}) from None
    if not isinstance(body, str) or not body.strip() or len(body) > 100000:
        raise ValidationError("Provide a message body of at most 100000 characters.")
    if any(c in to + subject for c in "\r\n\x00") or len(subject) > 998 or not subject.strip():
        raise ValidationError("A valid single-line subject and recipient are required.")
    row = MailDraft.objects.create(mailbox=mailbox, payload_ciphertext=sealed(mailbox, {
        "to": to, "subject": subject.strip(), "body": body,
    }), reply_to=parent, is_reply=parent is not None)
    return draft_detail(membership, row.id)


def draft_detail(membership, draft_id):
    _, mailbox = owned_mailbox(membership)
    row = MailDraft.objects.filter(mailbox=mailbox, pk=draft_id).first() if mailbox else None
    if row is None:
        raise NotFound("Draft not found.")
    delivery = MailDelivery.objects.filter(draft=row).first()
    return {"id": str(row.id), "is_reply": row.is_reply, **opened(mailbox, row.payload_ciphertext),
            "delivery": delivery_data(delivery) if delivery else None, "sent": False if not delivery else delivery.state == "sent"}


def mark_stale(mailbox):
    mailbox.deliveries.filter(state="processing", updated_at__lt=timezone.now() - timedelta(minutes=5)).update(
        state="uncertain", error_code="stale_processing_no_retry")


def delivery_data(row):
    recipient = None
    if row.draft_id and row.draft.mailbox_id == row.mailbox_id:
        recipient = opened(row.mailbox, row.draft.payload_ciphertext).get("to")
    return {"id": str(row.id), "state": row.state, "message_id": row.message_id or None,
            "recipient": recipient,
            "thread_id": row.thread_id or None, "error_code": row.error_code or None,
            "created_at": row.created_at, "updated_at": row.updated_at}


def deliveries(membership):
    _, mailbox = owned_mailbox(membership)
    if not mailbox:
        return {"items": []}
    mark_stale(mailbox)
    return {"items": [delivery_data(row) for row in mailbox.deliveries.select_related("mailbox", "draft").order_by("-created_at")[:50]]}


def send(membership, draft_id, *, idempotency_key, dry_run=True, confirm_send=False):
    member, mailbox = owned_mailbox(membership)
    draft = MailDraft.objects.select_related("reply_to").filter(mailbox=mailbox, pk=draft_id).first() if mailbox else None
    if draft is None:
        raise NotFound("Draft not found.")
    payload = opened(mailbox, draft.payload_ciphertext)
    existing = MailDelivery.objects.filter(draft=draft).first()
    if existing:
        if existing.idempotency_key != idempotency_key:
            raise Conflict("This draft already has a send attempt. Do not resend it.")
        return delivery_data(existing)
    if dry_run:
        return {"mode": "dry_run", "state": "not_sent", "preview": payload}
    if not confirm_send or not enabled("AUTOMATION_GMAIL_ENABLE_SEND"):
        raise ValidationError("Live sending requires administrator enablement and explicit confirmation.")
    approved = {address.strip().casefold() for address in setting("AUTOMATION_GMAIL_APPROVED_RECIPIENTS").split(",") if address.strip()}
    if not enabled("AUTOMATION_GMAIL_ALLOW_ANY_RECIPIENT") and payload["to"].casefold() not in approved:
        raise ValidationError("This recipient is not approved for live sending.")
    if mailbox.status != "connected":
        raise ValidationError("Connect your own mailbox first.")
    oauth_configuration()
    identity = opened(mailbox, mailbox.identity_ciphertext)["email"]
    if identity.casefold() != member.user.email.casefold():
        raise ValidationError("Mailbox identity no longer matches your signed-in account.")
    raw = EmailMessage(policy=SMTP)
    raw["From"], raw["To"], raw["Subject"] = identity, payload["to"], payload["subject"]
    thread_id = None
    if draft.is_reply:
        if not draft.reply_to or draft.reply_to.deleted:
            raise ValidationError("The original message is unavailable. Do not send an unthreaded reply.")
        parent = opened(mailbox, draft.reply_to.payload_ciphertext)
        message_id = parent["rfc_message_id"]
        if not re.fullmatch(r"<[^<>\s]+@[^<>\s]+>", message_id) or len(message_id) > 998:
            raise ValidationError("The original message has no safe reply header.")
        raw["In-Reply-To"] = message_id
        raw["References"] = message_id
        thread_id = draft.reply_to.thread_id
    raw.set_content(payload["body"])
    daily_limit = daily_send_limit()
    try:
        with transaction.atomic():
            current = AutomationMailbox.objects.select_for_update().get(pk=mailbox.pk)
            if current.status != "connected" or current.generation != mailbox.generation:
                raise Conflict("Mailbox connection changed.")
            if mailbox.deliveries.filter(created_at__gte=timezone.now() - timedelta(days=1)).count() >= daily_limit:
                raise ValidationError("Daily send limit reached.")
            delivery = MailDelivery.objects.create(mailbox=mailbox, draft=draft, idempotency_key=idempotency_key)
            delivery.rfc_message_id = f"<crm.{delivery.id}@{identity.rsplit('@', 1)[-1]}>"
            delivery.save(update_fields=["rfc_message_id"])
    except (IntegrityError, OperationalError):
        existing = MailDelivery.objects.filter(draft=draft, mailbox=mailbox).first()
        if existing and existing.idempotency_key == idempotency_key:
            return delivery_data(existing)
        raise Conflict("Send reservation conflicts. Check delivery history; do not retry automatically.") from None
    raw["Message-ID"] = delivery.rfc_message_id
    try:
        # Reservation is committed BEFORE the provider call. No caller can reuse this draft.
        verified_membership(member)
        token = access_token(mailbox)
        result = GmailProvider().send(token, raw.as_bytes(), thread_id)
        if not isinstance(result, dict) or not re.fullmatch(r"[a-zA-Z0-9]{1,256}", str(result.get("id", ""))):
            raise ProviderError("invalid_send_ack")
        delivery.state, delivery.message_id, delivery.thread_id = "sent", result["id"], result.get("threadId", "")
    except ProviderError as exc:
        delivery.state = "failed" if exc.status in {400, 401, 403, 404, 413, 429} else "uncertain"
        delivery.error_code = "provider_rejected" if delivery.state == "failed" else "provider_outcome_uncertain_no_retry"
    except (APIException, KeyError, TypeError, ValueError):
        delivery.state, delivery.error_code = "uncertain", "send_interrupted_no_retry"
    delivery.save(update_fields=["state", "message_id", "thread_id", "error_code", "updated_at"])
    return delivery_data(delivery)


def reconcile(membership, delivery_id):
    _, mailbox = owned_mailbox(membership, connected=True)
    delivery = MailDelivery.objects.filter(mailbox=mailbox, pk=delivery_id).first()
    if not delivery:
        raise NotFound("Delivery not found.")
    if delivery.state == "sent":
        return delivery_data(delivery)
    if delivery.state not in {"uncertain", "processing"}:
        raise ValidationError("Only an uncertain send can be reconciled.")
    provider = GmailProvider()
    try:
        token = access_token(mailbox)
        identity = opened(mailbox, mailbox.identity_ciphertext)["email"]
        matches = provider.find_sent(token, delivery.rfc_message_id)
        for reference in matches.get("messages", []):
            raw = provider.message(token, reference["id"])
            payload = message_payload(raw)
            if (payload["rfc_message_id"] == delivery.rfc_message_id
                    and parseaddr(payload["from"])[1].casefold() == identity.casefold()
                    and "SENT" in raw.get("labelIds", []) and raw.get("id") == reference["id"]
                    and re.fullmatch(r"[a-zA-Z0-9]{1,256}", str(raw.get("id", "")))):
                delivery.state, delivery.message_id = "sent", raw["id"]
                delivery.thread_id, delivery.error_code = raw.get("threadId", ""), ""
                delivery.save(update_fields=["state", "message_id", "thread_id", "error_code", "updated_at"])
                break
    except ProviderError:
        raise MailProviderUnavailable() from None
    return delivery_data(delivery)
