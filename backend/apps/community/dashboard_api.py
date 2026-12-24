"""Phase 4 endpoints: the dashboard's reads, delegation and pinned events.

Every one is private (`no-store`) and re-checks `can_manage_community` /
`can_delegate` against the organisation, in the service or here."""

from __future__ import annotations

from typing import cast

from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.organizations.exceptions import OrganizationNotFoundError
from apps.organizations.repositories import OrganizationRepository
from core.throttling import WriteThrottle

from .dashboard_selectors import ALLOWED_RANGES, DEFAULT_RANGE, get_analytics, get_completeness
from .exceptions import NotCommunityManagerError
from .permissions import can_manage_community
from .post_api import _private


def _manager_org(request: Request, organization_id):
    org = OrganizationRepository().get_active_by_id(organization_id)
    if org is None:
        raise OrganizationNotFoundError(str(organization_id))
    if not can_manage_community(cast(User, request.user), org):
        raise NotCommunityManagerError("You cannot manage this organiser's community.")
    return org


class AnalyticsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _manager_org(request, organization_id)
        try:
            days = int(request.query_params.get("days", DEFAULT_RANGE))
        except ValueError:
            days = DEFAULT_RANGE
        if days not in ALLOWED_RANGES:
            days = DEFAULT_RANGE
        return _private(Response(get_analytics(org.id, days=days)))


class CompletenessView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _manager_org(request, organization_id)
        return _private(Response(get_completeness(org)))


class ManagedOrganizationsView(APIView):
    """The organisations the caller helps run (as a delegate, not as owner)."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def get(self, request: Request) -> Response:
        from config.di import build_manager_service

        return _private(
            Response({"data": build_manager_service().managed_by(cast(User, request.user))})
        )


class GrantSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class ManagersView(APIView):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [WriteThrottle()] if self.request.method == "POST" else []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        from config.di import build_manager_service

        rows = build_manager_service().list_managers(
            actor=cast(User, request.user), organization_id=organization_id
        )
        return _private(Response({"data": rows}))

    @extend_schema(request=GrantSerializer, responses={201: dict})
    def post(self, request: Request, organization_id: str) -> Response:
        from config.di import build_manager_service

        payload = GrantSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        row = build_manager_service().grant(
            actor=cast(User, request.user),
            organization_id=organization_id,
            email=payload.validated_data["email"],
        )
        return _private(Response(row, status=status.HTTP_201_CREATED))


class ManagerDetailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(responses={204: None})
    def delete(self, request: Request, manager_id: str) -> Response:
        from config.di import build_manager_service

        build_manager_service().revoke(actor=cast(User, request.user), manager_id=manager_id)
        return _private(Response(status=status.HTTP_204_NO_CONTENT))


class FeaturedSerializer(serializers.Serializer):
    event_ids = serializers.ListField(child=serializers.UUIDField(), max_length=20)


class FeaturedEventsView(APIView):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [WriteThrottle()] if self.request.method == "PUT" else []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        from config.di import build_featured_service

        rows = build_featured_service().list_for_manager(
            actor=cast(User, request.user), organization_id=organization_id
        )
        return _private(Response({"data": rows}))

    @extend_schema(request=FeaturedSerializer, responses={200: dict})
    def put(self, request: Request, organization_id: str) -> Response:
        from config.di import build_featured_service

        payload = FeaturedSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        ids = build_featured_service().set_featured(
            actor=cast(User, request.user),
            organization_id=organization_id,
            event_ids=[str(i) for i in payload.validated_data["event_ids"]],
        )
        return _private(Response({"event_ids": ids}))
