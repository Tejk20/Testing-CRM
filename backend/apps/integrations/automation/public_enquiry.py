"""Public enquiry intake for the organization configured by the CRM operator."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import NotFound
from rest_framework.parsers import JSONParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.core.tenancy import tenant_context
from apps.integrations.models import AutomationAction
from apps.organizations.models import Organization
from apps.sales.models import Lead

from . import action_services as actions
from .mail_crypto import setting
from .serializers import StrictSerializer

SECTIONS = ("sales", "accounts", "operations")


class EnquiryInput(StrictSerializer):
    name = serializers.CharField(max_length=120)
    email = serializers.EmailField(max_length=254)
    department = serializers.ChoiceField(choices=SECTIONS)
    subject = serializers.CharField(max_length=100)
    message = serializers.CharField(max_length=2000)
    source = serializers.SlugField(max_length=60, required=False, default="website")
    submission_id = serializers.UUIDField()


def configured_organization():
    slug = setting("CRM_PUBLIC_ENQUIRY_ORG_SLUG")
    org = Organization.objects.filter(slug=slug, status=Organization.Status.ACTIVE).select_related("license__plan").first()
    license = getattr(org, "license", None)
    if not license or not license.is_valid or not {"automation", "crm"}.issubset(license.plan.modules):
        raise NotFound("This enquiry form is unavailable.")
    return org


def receive_enquiry(org, *, name, email, department, subject, message, source, submission_id):
    title = f"Customer enquiry: {subject}"
    details = f"From: {name}\nEmail: {email}\nSource: {source}\n\n{message}"
    role = actions.DEPARTMENTS[department][1]
    with tenant_context(org.pk), transaction.atomic():
        assignee = actions.members(org).filter(role=role).order_by("user_id").values_list("user_id", flat=True).first()
        task, created = AutomationAction.objects.get_or_create(
            organization=org, source_key=f"enquiry:{submission_id}",
            defaults={"title": title, "details": details, "department": department,
                      "assigned_to_id": assignee, "due_at": timezone.now() + timedelta(days=1)},
        )
        if not created:
            return
        if department == "sales":
            lead = Lead.objects.create(organization=org, name=name, email=email, source=source, assigned_to_id=assignee)
            task.prospect_id = lead.pk
        actions.event(task, "enquiry_received", created=True)
        actions.assigned_notice(task)
        if not assignee:
            ceos = actions.members(org).filter(role="ceo").values_list("user_id", flat=True)
            actions.notice(task, ceos, "assignment_required", "unassigned:enquiry")


class PublicEnquiryView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    parser_classes = [JSONParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "enquiry"

    def post(self, request):
        form = EnquiryInput(data=request.data)
        form.is_valid(raise_exception=True)
        receive_enquiry(configured_organization(), **form.validated_data)
        return Response({"received": True}, status=201)
