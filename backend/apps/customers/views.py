from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.core.viewsets import TenantModelViewSet

from .models import Customer
from .selectors import find_duplicate_candidates
from .serializers import CustomerSerializer


class CustomerViewSet(TenantModelViewSet):
    model = Customer
    serializer_class = CustomerSerializer
    rbac_resource = "customers"
    license_module = "crm"
    rbac_actions = {"duplicates": "read"}

    @extend_schema(
        parameters=[
            OpenApiParameter("email", str), OpenApiParameter("phone", str), OpenApiParameter("name", str),
            OpenApiParameter("exclude", str, description="customer id to leave out"),
        ],
        responses=inline_serializer(
            "DuplicateCandidates",
            {
                "candidates": inline_serializer(
                    "DuplicateCandidate",
                    {
                        "id": serializers.UUIDField(), "name": serializers.CharField(),
                        "email": serializers.CharField(), "phone": serializers.CharField(),
                        "company_name": serializers.CharField(),
                        "match": serializers.ListField(child=serializers.CharField()),
                        "strength": serializers.ChoiceField(choices=["strong", "weak"]),
                    },
                    many=True,
                ),
                "has_strong_match": serializers.BooleanField(),
            },
        ),
    )
    @action(detail=False, methods=["get"], url_path="duplicates")
    def duplicates(self, request):
        """GET /customers/duplicates/?email=&phone=&name=  -> possible matches (max 10)."""
        p = request.query_params
        candidates = find_duplicate_candidates(
            email=p.get("email", ""), phone=p.get("phone", ""), name=p.get("name", ""), exclude_id=p.get("exclude")
        )
        return Response({"candidates": candidates, "has_strong_match": any(c["strength"] == "strong" for c in candidates)})
