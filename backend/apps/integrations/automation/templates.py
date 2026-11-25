"""Versioned, deterministic drafts. No LLM, mailbox access or delivery side effects."""
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from rest_framework.exceptions import ValidationError


TEMPLATES = {
    "prospect_followup_v1": {
        "label": "Prospect follow-up", "record_type": "lead",
        "roles": {"ceo", "admin", "sales"}, "resource": "leads",
    },
    "customer_followup_v1": {
        "label": "Customer follow-up", "record_type": "customer",
        "roles": {"ceo", "admin", "sales"}, "resource": "customers",
    },
    "sales_update_request_v1": {
        "label": "Request a Sales update", "record_type": "followup",
        "roles": {"ceo", "admin"}, "resource": "leads",
    },
    "task_reminder_v1": {
        "label": "Remind the assigned salesperson", "record_type": "followup",
        "roles": {"ceo", "admin"}, "resource": "leads",
    },
}


def plain(value):
    printable = "".join(char if char.isprintable() else " " for char in str(value or ""))
    return " ".join(printable.split())[:200]


def render_draft(template_key, *, contact_name, recipient, sender_name, company_name,
                 prospect_name=None, due_at=None):
    try:
        validate_email(recipient)
    except DjangoValidationError:
        raise ValidationError({"recipient": "The authorized record needs a valid email address."}) from None
    if any(char in recipient for char in "\r\n"):
        raise ValidationError({"recipient": "The authorized record needs a valid email address."})
    contact = plain(contact_name) or "there"
    sender = plain(sender_name)
    company = plain(company_name)
    if template_key in {"prospect_followup_v1", "customer_followup_v1"}:
        subject = f"Following up from {company}"
        body = (
            f"Hello {contact},\n\nI am following up to see whether you need any further "
            "information or assistance. Please reply with your questions or a convenient "
            f"time to contact you.\n\nRegards,\n{sender}\n{company}"
        )
    else:
        prospect = plain(prospect_name)
        subject = ("Update requested: " if template_key == "sales_update_request_v1" else "Follow-up reminder: ") + prospect
        request = (
            "Please review the current status and share the next action."
            if template_key == "sales_update_request_v1"
            else "Please review the assigned follow-up and update its progress in the CRM."
        )
        body = (
            f"Hello {contact},\n\n{request}\n\nProspect: {prospect}\n"
            f"Recorded follow-up due: {due_at}\n\nRegards,\n{sender}\n{company}"
        )
    return {"to": recipient, "cc": [], "bcc": [], "subject": subject, "body": body}
