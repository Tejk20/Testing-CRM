"""Organization-owned Meta senders and single-use campaign authorization."""
import hashlib
import json
import secrets
from datetime import timedelta
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.exceptions import Conflict
from apps.core.tenancy import tenant_context
from apps.integrations.models import WhatsAppCampaignGrant, WhatsAppSender
from apps.rbac.roles import Role

from .gmail_provider import NoRedirect
from .mail_crypto import decrypt, encrypt
from .serializers import StrictSerializer
from .services import verified_membership
from .views import AutomationView


MANAGERS = {Role.CEO, Role.ADMIN}
CAMPAIGN_ROLES = MANAGERS | {Role.SALES}
CODE_LIFETIME = timedelta(minutes=30)
MAX_RECIPIENTS = 10


class SenderInput(StrictSerializer):
    phone_number_id = serializers.RegexField(r"\A[0-9]{5,32}\Z")
    access_token = serializers.RegexField(r"\A[A-Za-z0-9._~-]{20,2048}\Z", write_only=True)


class RecipientInput(StrictSerializer):
    to = serializers.RegexField(r"\A[1-9][0-9]{7,14}\Z")
    name = serializers.RegexField(r"\A[^\r\n\t]{1,100}\Z")


class CampaignInput(StrictSerializer):
    template = serializers.RegexField(r"\A[a-z0-9_]{1,512}\Z")
    language = serializers.RegexField(r"\A[a-z]{2,3}(?:_[A-Z]{2})?\Z")
    recipients = RecipientInput(many=True, allow_empty=False, max_length=MAX_RECIPIENTS)

    def validate_recipients(self, recipients):
        if len({row["to"] for row in recipients}) != len(recipients):
            raise serializers.ValidationError("Each recipient number must be unique.")
        return recipients


class WhatsAppSenderView(AutomationView):
    def get(self, request):
        member = verified_membership(request.membership)
        sender = WhatsAppSender.objects.filter(organization_id=member.organization_id).first()
        return Response({
            "configured": sender is not None,
            "phone_number_id": sender.phone_number_id if sender else "",
            "can_manage": member.role in MANAGERS,
            "can_launch": member.role in CAMPAIGN_ROLES,
        })

    def put(self, request):
        member = verified_membership(request.membership)
        if member.role not in MANAGERS:
            raise PermissionDenied("Only organization admins can manage the WhatsApp sender.")
        data = SenderInput(data=request.data)
        data.is_valid(raise_exception=True)
        WhatsAppSender.objects.update_or_create(
            organization_id=member.organization_id,
            defaults={
                "phone_number_id": data.validated_data["phone_number_id"],
                "encrypted_token": encrypt(data.validated_data["access_token"]),
            },
        )
        return self.get(request)


def digest(code):
    return hashlib.sha256(code.encode()).hexdigest()


class WhatsAppCampaignCodeView(AutomationView):
    def post(self, request):
        member = verified_membership(request.membership)
        if member.role not in CAMPAIGN_ROLES:
            raise PermissionDenied("Campaign authorization requires an Admin, CEO, or Sales role.")
        sender = WhatsAppSender.objects.filter(organization_id=member.organization_id).first()
        if sender is None:
            raise ValidationError("Connect your organization's WhatsApp sender first.")
        code = secrets.token_urlsafe(32)
        WhatsAppCampaignGrant.objects.create(
            sender=sender, issued_by=member, secret_digest=digest(code), sender_version=sender.updated_at,
        )
        return Response({"code": code, "expires_in_minutes": 30}, headers={"Cache-Control": "no-store"})


def send_template(sender, token, recipient, template, language):
    payload = {
        "messaging_product": "whatsapp",
        "to": recipient["to"],
        "type": "template",
        "template": {
            "name": template, "language": {"code": language},
            "components": [{"type": "body", "parameters": [{"type": "text", "text": recipient["name"]}]}],
        },
    }
    request = Request(
        f"https://graph.facebook.com/v25.0/{sender.phone_number_id}/messages",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with build_opener(NoRedirect()).open(request, timeout=6) as response:
            message_id = json.loads(response.read(65536))["messages"][0]["id"]
        if isinstance(message_id, str) and message_id.startswith("wamid."):
            return {"status": "accepted", "message_id": message_id}
    except HTTPError as error:
        return {"status": "rejected" if 400 <= error.code < 500 else "unconfirmed", "http_status": error.code}
    except (URLError, OSError, ValueError, KeyError, IndexError, TypeError):
        pass
    return {"status": "unconfirmed"}


class WhatsAppCampaignSendView(APIView):
    """The one-time, tenant-bound code authenticates this n8n-only endpoint."""
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        code = request.headers.get("X-CRM-WhatsApp-Campaign", "")
        if len(code) != 43:
            raise PermissionDenied("Invalid or expired campaign code.")
        data = CampaignInput(data=request.data)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            grant = WhatsAppCampaignGrant.objects.select_related("sender", "issued_by").filter(
                secret_digest=digest(code), created_at__gte=timezone.now() - CODE_LIFETIME,
            ).first()
            if grant is None:
                raise PermissionDenied("Invalid or expired campaign code.")
            sender = grant.sender
            with tenant_context(sender.organization_id):
                member = verified_membership(grant.issued_by)
            if member.role not in CAMPAIGN_ROLES or grant.sender_version != sender.updated_at:
                raise PermissionDenied("Campaign access changed. Create a new campaign code in CRM.")
            token = decrypt(sender.encrypted_token)
            # Claim before network I/O. A retry cannot replay a partially sent campaign.
            claimed = WhatsAppCampaignGrant.objects.filter(pk=grant.pk, claimed_at__isnull=True).update(
                claimed_at=timezone.now(),
            )
            if not claimed:
                raise Conflict("This campaign code has already been used.")

        payload = data.validated_data
        results = []
        for index, recipient in enumerate(payload["recipients"], start=1):
            outcome = send_template(sender, token, recipient, payload["template"], payload["language"])
            results.append({"row": index, **outcome})
            WhatsAppCampaignGrant.objects.filter(pk=grant.pk).update(results=results)
        return Response({"results": results})
