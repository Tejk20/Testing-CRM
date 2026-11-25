from rest_framework import serializers
from rest_framework.parsers import MultiPartParser, FormParser
from rest_framework.response import Response
from drf_spectacular.utils import extend_schema
from drf_spectacular.types import OpenApiTypes
from .views import AutomationView
from .serializers import StrictSerializer, EmptyQuerySerializer
from . import marketing_services as service


class SiteInput(StrictSerializer):
    website_url = serializers.CharField(max_length=2048)
    ga4_property_id = serializers.CharField(max_length=32, required=False, default="", allow_blank=True)
    search_console_property = serializers.CharField(max_length=2048, required=False, default="", allow_blank=True)
    version = serializers.IntegerField(min_value=0)


class DemoQuery(StrictSerializer):
    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)


class AuditInput(StrictSerializer):
    file = serializers.FileField(max_length=150)


class EventInput(StrictSerializer):
    event_name = serializers.ChoiceField(choices=[event["name"] for event in service.EVENTS])
    properties = serializers.DictField(child=serializers.CharField(max_length=120), allow_empty=True)


def validated(serializer, data):
    value = serializer(data=data); value.is_valid(raise_exception=True)
    return value.validated_data


class MarketingOverviewView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(service.overview(request.membership))


class MarketingConfigurationView(AutomationView):
    @extend_schema(request=SiteInput, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(service.configure(request.membership, **validated(SiteInput, request.data)))


class MarketingDemoView(AutomationView):
    @extend_schema(parameters=[DemoQuery], responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        return Response(service.demo_report(request.membership, **validated(DemoQuery, request.query_params)))


class MarketingAuditView(AutomationView):
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(request=AuditInput, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(service.import_audit(request.membership, **validated(AuditInput, request.data)))


class MarketingEventView(AutomationView):
    @extend_schema(request=EventInput, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(service.validate_event(request.membership, **validated(EventInput, request.data)))


class MarketingRulesView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(service.preview_rules(request.membership))
