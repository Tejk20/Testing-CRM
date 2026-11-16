import uuid
from datetime import timedelta

from django.contrib.auth import authenticate
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.audit.services import log_action
from apps.licensing.models import License, Plan
from apps.organizations.models import Membership, Organization
from apps.rbac.policy import permissions_for
from apps.rbac.roles import Role

from .models import User
from .serializers import LoginSerializer, RegisterOrganizationSerializer
from .tokens import issue_tokens


class InvalidCredentials(APIException):
    status_code = 401
    default_detail = "Invalid email or password."
    default_code = "invalid_credentials"


class RegisterOrganizationView(APIView):
    """Self-serve sign-up: creates org + CEO user + 14-day trial license in one transaction."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    @extend_schema(request=RegisterOrganizationSerializer, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        s = RegisterOrganizationSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data

        with transaction.atomic():
            org = Organization.objects.create(
                name=d["organization_name"],
                slug=f"{slugify(d['organization_name'])[:60]}-{uuid.uuid4().hex[:6]}",
            )
            user = User.objects.create_user(email=d["email"], password=d["password"], full_name=d["full_name"])
            membership = Membership.objects.create(user=user, organization=org, role=Role.CEO)
            plan, _ = Plan.objects.get_or_create(
                code="trial",
                defaults={"name": "Free Trial", "max_seats": 3, "modules": ["crm"]},
            )
            today = timezone.localdate()
            License.objects.create(
                organization=org,
                plan=plan,
                status=License.Status.TRIAL,
                seats=plan.max_seats,
                starts_on=today,
                valid_until=today + timedelta(days=14),
            )
            log_action(
                request=request,
                org_id=org.id,
                actor=user,
                action="org.register",
                resource_type="organization",
                resource_id=str(org.id),
            )

        return Response(
            {"organization": {"id": str(org.id), "name": org.name}, "tokens": issue_tokens(user, membership)},
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    @extend_schema(request=LoginSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        s = LoginSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data

        user = authenticate(request, email=d["email"].lower(), password=d["password"])
        if user is None:
            raise InvalidCredentials()

        memberships = Membership.objects.select_related("organization").filter(
            user=user, is_active=True, organization__status=Organization.Status.ACTIVE
        )
        if d.get("organization_id"):
            memberships = memberships.filter(organization_id=d["organization_id"])
        memberships = list(memberships)

        if not memberships:
            raise PermissionDenied("You do not belong to an active organization.")
        if len(memberships) > 1:
            return Response(
                {
                    "requires_org_selection": True,
                    "organizations": [{"id": str(m.organization_id), "name": m.organization.name} for m in memberships],
                }
            )

        m = memberships[0]
        log_action(
            request=request,
            org_id=m.organization_id,
            actor=user,
            action="auth.login",
            resource_type="user",
            resource_id=str(user.id),
        )
        return Response({"requires_org_selection": False, "tokens": issue_tokens(user, m)})


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        m = request.membership
        return Response(
            {
                "user": {"id": str(request.user.id), "email": request.user.email, "full_name": request.user.full_name},
                "organization": {"id": str(m.organization_id), "name": m.organization.name},
                "role": m.role,
                "permissions": permissions_for(m.role),
            }
        )
