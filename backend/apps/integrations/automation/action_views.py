from drf_spectacular.utils import extend_schema
from drf_spectacular.types import OpenApiTypes
from rest_framework import serializers
from rest_framework.response import Response
from .views import AutomationView
from .serializers import StrictSerializer, EmptyQuerySerializer
from . import action_services as actions


class TaskInput(StrictSerializer):
    title = serializers.CharField(max_length=240)
    department = serializers.ChoiceField(choices=list(actions.DEPARTMENTS))
    due_at = serializers.DateTimeField()
    assigned_to_id = serializers.UUIDField(required=False, allow_null=True)
    idempotency_key = serializers.UUIDField()


class TaskUpdate(StrictSerializer):
    version = serializers.IntegerField(min_value=1)
    operation = serializers.ChoiceField(choices=["assign", "complete", "delete"])
    assigned_to_id = serializers.UUIDField(required=False, allow_null=True)


def validated(serializer, values):
    value = serializer(data=values); value.is_valid(raise_exception=True)
    return value.validated_data


class ActionCenterView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(actions.overview(request.membership))


class AssignedTasksView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(actions.overview(request.membership, assigned_only=True))


class SectionTasksView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request, section):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(actions.overview(request.membership, section=section))


class ActionCreateView(AutomationView):
    @extend_schema(operation_id="automation_department_task_create", request=TaskInput, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(actions.create(request.membership, **validated(TaskInput, request.data)))


class ActionUpdateView(AutomationView):
    @extend_schema(operation_id="automation_department_task_update", request=TaskUpdate, responses={200: OpenApiTypes.OBJECT})
    def post(self, request, task_id):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(actions.update(request.membership, task_id, **validated(TaskUpdate, request.data)))


class ActionRunView(AutomationView):
    @extend_schema(request=EmptyQuerySerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request):
        validated(EmptyQuerySerializer, request.query_params); validated(EmptyQuerySerializer, request.data)
        member = actions.verified_membership(request.membership); actions.manager(member)
        return Response(actions.reconcile_organization(member.organization_id))


class NoticeReadView(AutomationView):
    @extend_schema(request=EmptyQuerySerializer, responses={200: OpenApiTypes.OBJECT})
    def post(self, request, notice_id):
        validated(EmptyQuerySerializer, request.query_params); validated(EmptyQuerySerializer, request.data)
        return Response(actions.read_notice(request.membership, notice_id))


class ActionHistoryView(AutomationView):
    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request, task_id):
        validated(EmptyQuerySerializer, request.query_params)
        return Response(actions.history(request.membership, task_id))
