"""Isolated predeployment marketing preparation. Never fetches a website or calls an external API."""
from collections import Counter
import csv
from datetime import timedelta
import hashlib
import io
import ipaddress
import re
from urllib.parse import urlparse, urlunparse
from django.db import IntegrityError, OperationalError, transaction
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError
from apps.core.exceptions import Conflict
from apps.integrations.models import MarketingSiteSettings, MarketingAuditImport
from apps.rbac.roles import Role
from .services import organization_zone, verified_membership
from .marketing_providers import DisconnectedAnalyticsProvider, SyntheticAnalyticsProvider

EVENTS = [
    {"name": "generate_lead", "purpose": "An enquiry form was successfully submitted", "properties": ["form_id", "campaign_id", "channel", "page_path"]},
    {"name": "sign_up", "purpose": "Registration completed successfully", "properties": ["channel", "page_path"]},
    {"name": "campaign_landing_view", "purpose": "A tagged campaign landing page was viewed", "properties": ["campaign_id", "channel", "page_path"]},
]
RULES = [
    {"key": "traffic_drop", "label": "Investigate a traffic drop", "source": "GA4", "condition": "At least 100 baseline active users and a 25% drop across equal periods", "department": "Marketing", "state": "dry_run_only"},
    {"key": "search_click_drop", "label": "Review search visibility", "source": "Search Console", "condition": "At least 100 baseline clicks and a 20% drop across equal periods", "department": "Marketing", "state": "dry_run_only"},
    {"key": "broken_pages", "label": "Repair broken website pages", "source": "Screaming Frog CSV", "condition": "One or more imported URLs returned HTTP 4xx/5xx or failed to crawl", "department": "Website team", "state": "dry_run_only"},
]


def authorized(membership, *, manage=False):
    member = verified_membership(membership)
    if member.role not in {Role.CEO, Role.ADMIN, Role.SALES} or (manage and member.role not in {Role.CEO, Role.ADMIN}):
        raise PermissionDenied("Marketing preparation is available to CEO/Admin and read-only Sales users.")
    return member


def website(value):
    uri = urlparse(value.strip())
    if (uri.scheme not in {"https", "http"} or not uri.hostname or uri.username or uri.password
            or uri.query or uri.fragment or uri.path not in {"", "/"}):
        raise ValidationError("Enter the public website origin, without a page path, credentials or query parameters.")
    host = uri.hostname.lower()
    if "." not in host or host.endswith((".local", ".internal")) or host == "localhost":
        raise ValidationError("Use a public website hostname. No website will be contacted during setup.")
    try:
        ipaddress.ip_address(host)
    except ValueError:
        pass
    else:
        raise ValidationError("Use a website hostname rather than an IP address.")
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?", host) or ".." in host:
        raise ValidationError("Use a valid website hostname.")
    try:
        if uri.port not in {None, 80 if uri.scheme == "http" else 443}: raise ValueError()
    except ValueError:
        raise ValidationError("Use the standard HTTP or HTTPS port.") from None
    origin = uri.scheme + "://" + host
    try: URLValidator(schemes=["https", "http"])(origin)
    except DjangoValidationError: raise ValidationError("Use a valid website hostname.") from None
    return origin


def configuration(member):
    row = MarketingSiteSettings.objects.filter(organization_id=member.organization_id).first()
    return {"website_url": row.website_url if row else "", "ga4_property_id": row.ga4_property_id if row else "",
            "search_console_property": row.search_console_property if row else "", "version": row.version if row else 0}


def audit_data(row):
    return {"id": str(row.id), "source": "uploaded_screaming_frog_csv", "created_at": row.created_at, **row.summary}


def overview(membership):
    member = authorized(membership)
    config = configuration(member)
    host = urlparse(config["website_url"]).hostname if config["website_url"] else None
    audit = MarketingAuditImport.objects.filter(organization_id=member.organization_id, website_host=host).order_by("-created_at").first() if host else None
    return {"mode": "predeployment", "can_manage": member.role in {Role.CEO, Role.ADMIN}, "configuration": config,
        "connections": [{"provider": key, "state": "not_connected", "verified": False} for key in ("ga4", "search_console", "clarity", "bing_ai")],
        "live_report": DisconnectedAnalyticsProvider().report(None, None), "latest_audit": audit_data(audit) if audit else None,
        "events": EVENTS, "rules": RULES, "live_rules_enabled": False,
        "limitations": ["No live visitors, rankings or AI citation data is collected.", "Marketing is not yet an existing backend role; CEO/Admin manage and Sales can read.",
                         "Production OAuth connectors, consent-aware tracking and scheduled provider sync require deployment work."]}


def configure(membership, *, website_url, ga4_property_id="", search_console_property="", version):
    member = authorized(membership, manage=True)
    origin = website(website_url)
    host = urlparse(origin).hostname
    if ga4_property_id and not re.fullmatch(r"[1-9][0-9]{0,19}", ga4_property_id):
        raise ValidationError({"ga4_property_id": "Use the numeric GA4 property ID, not a G- measurement ID."})
    if search_console_property:
        if search_console_property.startswith("sc-domain:"):
            domain = search_console_property[len("sc-domain:"):].lower()
            if "." not in domain or not (host == domain or host.endswith("." + domain)) or not re.fullmatch(r"[a-z0-9.-]+", domain):
                raise ValidationError("Search Console property must correspond to the configured website.")
        elif search_console_property not in {origin, origin + "/"}:
            raise ValidationError("Use the matching URL-prefix property or sc-domain:your-domain.")
    try:
        with transaction.atomic():
            row = MarketingSiteSettings.objects.select_for_update().filter(organization=member.organization).first()
            if version != (row.version if row else 0): raise Conflict("Configuration changed. Reload before saving.")
            if row is None: row = MarketingSiteSettings(organization=member.organization, version=0)
            row.website_url, row.ga4_property_id, row.search_console_property = origin, ga4_property_id, search_console_property
            row.version += 1; row.save()
    except (IntegrityError, OperationalError):
        raise Conflict("Configuration is being updated. Reload before saving.") from None
    return {"configuration": configuration(member), "connected": False, "message": "Setup saved only. No ownership verification, OAuth connection or external request was performed."}


def date_range(member, start=None, end=None):
    today = timezone.now().astimezone(organization_zone(member.organization.timezone)).date()
    end = end or today; start = start or end - timedelta(days=6)
    if start > end or (end - start).days > 30:
        raise ValidationError("Choose a date range of 1 to 31 days.")
    return start, end


def demo_report(membership, *, start=None, end=None):
    member = authorized(membership); start, end = date_range(member, start, end)
    return SyntheticAnalyticsProvider().report(start, end)


def import_audit(membership, file):
    member = authorized(membership, manage=True)
    config = configuration(member)
    if not config["website_url"]: raise ValidationError("Save a website origin before importing an audit.")
    if file.size > 1024 * 1024: raise ValidationError("CSV must be no larger than 1 MiB.")
    raw = file.read(1024 * 1024 + 1)
    if len(raw) > 1024 * 1024: raise ValidationError("CSV exceeds 1 MiB.")
    try: text = raw.decode("utf-8-sig")
    except UnicodeDecodeError: raise ValidationError("Use a UTF-8 CSV export.") from None
    if "\x00" in text: raise ValidationError("Invalid CSV content.")
    host = urlparse(config["website_url"]).hostname
    normalize = lambda value: re.sub(r"[\s-]+", "_", value.strip().lower())
    counts = Counter(); findings = []; seen = set(); external = 0; scanned = 0
    try:
        reader = csv.reader(io.StringIO(text), strict=True)
        headers = [normalize(value) for value in next(reader)]
        if len(headers) > 40 or len(set(headers)) != len(headers) or not {"address", "status_code", "content_type"} <= set(headers):
            raise ValidationError("CSV needs unique Address, Status Code and Content Type columns (maximum 40 columns).")
        for index, cells in enumerate(reader, 1):
            if index > 500: raise ValidationError("Import at most 500 URL rows per CSV.")
            if not cells: continue
            if len(cells) != len(headers) or any(len(value) > 8192 for value in cells): raise ValidationError("Invalid CSV row shape or oversized value.")
            row = dict(zip(headers, cells)); uri = urlparse(row["address"].strip())
            if uri.scheme not in {"http", "https"} or not uri.hostname or uri.username or uri.password:
                raise ValidationError("Every Address must be an HTTP(S) URL without credentials.")
            if uri.hostname.lower() != host:
                external += 1; continue
            safe_url = urlunparse((uri.scheme, uri.hostname.lower(), uri.path or "/", "", "", ""))
            # Strip query/fragment values from stored evidence; query variants share one audit row.
            if safe_url in seen: continue
            seen.add(safe_url)
            if not re.fullmatch(r"[0-9]{1,3}", row["status_code"].strip()): raise ValidationError("Status Code must be an HTTP status or 0 for a failed crawl.")
            code = int(row["status_code"])
            if code != 0 and not 100 <= code <= 599: raise ValidationError("Invalid HTTP status code.")
            issues = []
            if code == 0 or code >= 400: issues.append("broken_or_failed_url")
            if 300 <= code < 400: counts["redirects"] += 1
            if code == 200 and "text/html" in row["content_type"].lower():
                for column, issue in (("title_1", "missing_title"), ("meta_description_1", "missing_meta_description"), ("h1_1", "missing_h1")):
                    if column in row and not row[column].strip(): issues.append(issue)
            for issue in issues:
                counts[issue] += 1
                if len(findings) < 200: findings.append({"url": safe_url, "issue": issue, "status_code": code})
            scanned += 1
    except (StopIteration, csv.Error, ValueError):
        raise ValidationError("Malformed CSV export.") from None
    if scanned == 0: raise ValidationError("No URLs matched the configured website hostname.")
    summary = {"mode": "imported_audit", "urls_scanned": scanned, "ignored_external_urls": external,
        "counts": dict(counts), "findings": findings, "findings_truncated": sum(value for key, value in counts.items() if key != "redirects") > len(findings),
        "missing_check_columns": [name for name in ("title_1", "meta_description_1", "h1_1") if name not in headers]}
    result, made = MarketingAuditImport.objects.get_or_create(organization=member.organization, website_host=host, content_digest=hashlib.sha256(raw).hexdigest(),
        defaults={"imported_by": member.user, "summary": summary})
    return {"audit": audit_data(result), "duplicate": not made, "external_requests": 0}


def validate_event(membership, *, event_name, properties):
    authorized(membership)
    definition = next((value for value in EVENTS if value["name"] == event_name), None)
    if not definition or set(properties) - set(definition["properties"]): raise ValidationError("Unknown event or property. Personal fields and free text are not accepted.")
    for key, value in properties.items():
        if not isinstance(value, str) or not value or len(value) > 120 or "@" in value:
            raise ValidationError("Use short system identifiers, not names, emails or free text.")
        if key == "page_path":
            if not value.startswith("/") or value.startswith("//") or any(c in value for c in "?#\\\r\n") or re.search(r"[0-9]{7,}", value):
                raise ValidationError("Use a public page path without query strings or personal identifiers.")
        elif not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", value):
            raise ValidationError("Use system identifier characters only.")
    return {"valid": True, "mode": "validation_only", "stored": False, "sent": False,
            "message": "Event shape checked locally. Tracking is not installed; use system-generated identifiers only."}


def period_drop(current, baseline, *, threshold_percent, minimum_baseline=100):
    if baseline < minimum_baseline:
        return {"matched": False, "drop_percent": None, "reason": "insufficient_baseline"}
    drop = (baseline - current) / baseline * 100
    return {"matched": drop >= threshold_percent, "drop_percent": round(drop, 2), "reason": "threshold_evaluated"}


def preview_rules(membership):
    member = authorized(membership)
    config = configuration(member); host = urlparse(config["website_url"]).hostname if config["website_url"] else None
    latest = MarketingAuditImport.objects.filter(organization=member.organization, website_host=host).order_by("-created_at").first() if host else None
    broken = latest.summary["counts"].get("broken_or_failed_url", 0) if latest else 0
    return {"mode": "dry_run_only", "tasks_created": 0, "notifications_sent": 0, "emails_sent": 0,
        "evaluations": [
            {"rule": "traffic_drop", "source": "synthetic_example", "current": 70, "baseline": 120,
             **period_drop(70, 120, threshold_percent=25), "action": "Would propose a Marketing investigation task. No task created."},
            {"rule": "search_click_drop", "source": "not_connected", "matched": None, "action": "Waiting for Search Console evidence."},
            {"rule": "broken_pages", "source": "uploaded_audit" if latest else "not_imported", "matched": broken > 0 if latest else None,
             "count": broken, "action": "Would propose a website repair task." if broken else "No repair task proposed from available audit data."},
        ]}
