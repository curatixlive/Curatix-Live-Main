from __future__ import annotations

from typing import cast

from drf_spectacular.utils import extend_schema
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from config.di import build_billing_service
from core.throttling import WriteThrottle

from .schemas import GstProfileSerializer, InvoiceSerializer

_EMPTY = {
    "has_gst": False,
    "gstin": "",
    "legal_name": "",
    "address": "",
    "state": "",
    "generate_invoices": False,
    "gst_included": True,
    "add_gst_on_top": False,
    "gst_rate_bps": 1800,
}


def _private(response: Response) -> Response:
    response["Cache-Control"] = "private, no-store"
    return response


class BillingProfileView(APIView):
    """GET/PUT /organizations/{id}/billing — the organiser's GST settings."""

    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [WriteThrottle()] if self.request.method == "PUT" else super().get_throttles()

    @extend_schema(responses={200: GstProfileSerializer}, operation_id="billing_profile_get")
    def get(self, request: Request, organization_id: str) -> Response:
        row = build_billing_service().get_profile(
            organization_id=organization_id, actor_id=cast(User, request.user).id
        )
        data = GstProfileSerializer(row).data if row else _EMPTY
        return _private(Response(data))

    @extend_schema(request=GstProfileSerializer, responses={200: GstProfileSerializer})
    def put(self, request: Request, organization_id: str) -> Response:
        payload = GstProfileSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        row = build_billing_service().update_profile(
            organization_id=organization_id,
            actor_id=cast(User, request.user).id,
            data=payload.validated_data,
        )
        return _private(Response(GstProfileSerializer(row).data))


class InvoiceListView(APIView):
    """GET /organizations/{id}/invoices — the latest 50 invoices issued."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: InvoiceSerializer(many=True)})
    def get(self, request: Request, organization_id: str) -> Response:
        rows = build_billing_service().list_invoices(
            organization_id=organization_id, actor_id=cast(User, request.user).id
        )
        return _private(Response({"data": InvoiceSerializer(rows, many=True).data}))
