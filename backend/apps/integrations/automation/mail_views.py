"""Every operation is authenticated, licensed and scoped to the requesting mailbox owner."""
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema
from drf_spectacular.types import OpenApiTypes
from . import mail_services as mail
from .views import AutomationView
from .serializers import (EmptyQuerySerializer, OAuthCompleteSerializer, MailComposeSerializer,
                          MailListSerializer, MailSendSerializer, MailSyncSerializer)


class MailOperationView(AutomationView):
    operation = None
    serializer_class = EmptyQuerySerializer

    def post(self, request, **kwargs):
        query = EmptyQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(self.operation(request.membership, **kwargs, **serializer.validated_data))


class OAuthStartView(MailOperationView):
    operation = staticmethod(mail.begin_oauth)


class OAuthCompleteView(MailOperationView):
    operation = staticmethod(mail.complete_oauth)
    serializer_class = OAuthCompleteSerializer


class MailDisconnectView(MailOperationView):
    operation = staticmethod(mail.disconnect)


class MailSyncView(MailOperationView):
    operation = staticmethod(mail.sync)
    serializer_class = MailSyncSerializer


class MailComposeView(MailOperationView):
    operation = staticmethod(mail.create_draft)
    serializer_class = MailComposeSerializer


class MailSendView(MailOperationView):
    operation = staticmethod(mail.send)
    serializer_class = MailSendSerializer


class MailReadView(MailOperationView):
    operation = staticmethod(mail.mark_read)


class MailReconcileView(MailOperationView):
    operation = staticmethod(mail.reconcile)


class MailQueryView(AutomationView):
    operation = None
    serializer_class = EmptyQuerySerializer

    def get(self, request, **kwargs):
        serializer = self.serializer_class(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        return Response(self.operation(request.membership, **kwargs, **serializer.validated_data))


class MailListView(MailQueryView):
    operation = staticmethod(mail.messages)
    serializer_class = MailListSerializer

    @extend_schema(operation_id="automation_mail_inbox_list", parameters=[MailListSerializer], responses={200: OpenApiTypes.OBJECT})
    def get(self, request, **kwargs):
        return super().get(request, **kwargs)


class MailDetailView(MailQueryView):
    operation = staticmethod(mail.message_detail)


class MailDraftDetailView(MailQueryView):
    operation = staticmethod(mail.draft_detail)


class MailDeliveriesView(MailQueryView):
    operation = staticmethod(mail.deliveries)
