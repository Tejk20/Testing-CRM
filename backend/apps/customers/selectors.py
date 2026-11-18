from django.db.models import Q

from .models import Customer
from .normalize import normalize_email, normalize_phone


def find_duplicate_candidates(*, email="", phone="", name="", exclude_id=None, limit=10):
    """Existing customers (current tenant only) that may be the same person.

    strong = same email or same phone number. weak = same name only (a warning, never a block:
    two different people can share a name).
    """
    email_n, phone_n, name_n = normalize_email(email), normalize_phone(phone), (name or "").strip()
    query = Q(pk__in=[])  # matches nothing unless a criterion is supplied
    if email_n:
        query |= Q(email__iexact=email_n)
    if phone_n:
        query |= Q(phone_normalized=phone_n)
    if name_n:
        query |= Q(name__iexact=name_n)
    qs = Customer.objects.filter(query)
    if exclude_id:
        qs = qs.exclude(pk=exclude_id)

    out = []
    for c in qs.order_by("name", "id")[:limit]:
        match = []
        if email_n and normalize_email(c.email) == email_n:
            match.append("email")
        if phone_n and c.phone_normalized == phone_n:
            match.append("phone")
        if name_n and c.name.strip().lower() == name_n.lower():
            match.append("name")
        out.append(
            {
                "id": str(c.pk),
                "name": c.name,
                "email": c.email,
                "phone": c.phone,
                "company_name": c.company_name,
                "match": match,
                "strength": "strong" if ("email" in match or "phone" in match) else "weak",
            }
        )
    return out
