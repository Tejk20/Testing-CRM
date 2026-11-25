"""Native role workspace APIs. These endpoints do not send email or call Make."""
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.licensing.permissions import HasActiveLicense

from . import services
from .serializers import EmailDraftSerializer, EmptyQuerySerializer, WorkspaceQuerySerializer


class AutomationView(APIView):
    permission_classes = [IsAuthenticated, HasActiveLicense]
    license_module = "automation"


class WorkspaceView(AutomationView):
    @extend_schema(parameters=[WorkspaceQuerySerializer], responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        query = WorkspaceQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        return Response(services.workspace(request.membership, **query.validated_data))


class EmailTemplateView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        query = EmptyQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        return Response({"templates": services.template_catalog(request.membership)})


class EmailDraftView(AutomationView):
    @extend_schema(request=EmailDraftSerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        query = EmptyQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        serializer = EmailDraftSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(services.email_draft(request.membership, **serializer.validated_data))


class MailboxStatusView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        query = EmptyQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        from .mail_services import status
        return Response(status(request.membership))
