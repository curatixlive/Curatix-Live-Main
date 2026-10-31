from __future__ import annotations

from typing import cast

from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from config.di import build_wallet_service
from core.throttling import WriteThrottle

from .repositories import PayoutAccountRepository, PayoutRequestRepository
from .schemas import (
    AdminPayoutSerializer,
    KycRequestSerializer,
    PayoutAccountSerializer,
    PayoutRequestSerializer,
    PayoutSerializer,
    PayoutSettingsSerializer,
    WalletEntrySerializer,
)


def _private(response: Response) -> Response:
    response["Cache-Control"] = "private, no-store"
    return response


def _settings_payload(row) -> dict:
    return dict(PayoutSettingsSerializer(row).data)


class WalletView(APIView):
    """GET /organizations/{id}/wallet — KYC state, balances, ledger, payouts."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: None}, operation_id="wallet_overview")
    def get(self, request: Request, organization_id: str) -> Response:
        data = build_wallet_service().overview(
            organization_id=organization_id, actor_id=cast(User, request.user).id
        )
        account = data["account"]
        return _private(
            Response(
                {
                    "organization_id": data["organization_id"],
                    "account": PayoutAccountSerializer(account).data if account else None,
                    "balances": data["balances"],
                    "entries": WalletEntrySerializer(data["entries"], many=True).data,
                    "payouts": PayoutSerializer(data["payouts"], many=True).data,
                    "settings": _settings_payload(data["settings"]),
                }
            )
        )


class KycView(APIView):
    """POST /organizations/{id}/wallet/kyc — submit KYC; POST .../refresh to recheck."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=KycRequestSerializer, responses={200: None}, operation_id="wallet_kyc")
    def post(self, request: Request, organization_id: str) -> Response:
        body = KycRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        account = build_wallet_service().submit_kyc(
            organization_id=organization_id,
            actor_id=cast(User, request.user).id,
            details=dict(body.validated_data),
        )
        return _private(Response(PayoutAccountSerializer(account).data))


class KycRefreshView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=None, responses={200: None}, operation_id="wallet_kyc_refresh")
    def post(self, request: Request, organization_id: str) -> Response:
        account = build_wallet_service().refresh_kyc(
            organization_id=organization_id, actor_id=cast(User, request.user).id
        )
        return _private(Response(PayoutAccountSerializer(account).data if account else None))


class PayoutView(APIView):
    """POST /organizations/{id}/wallet/payouts — quote (`preview`) or request a payout."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(
        request=PayoutRequestSerializer, responses={201: None}, operation_id="wallet_payout"
    )
    def post(self, request: Request, organization_id: str) -> Response:
        body = PayoutRequestSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        service = build_wallet_service()
        if body.validated_data["preview"]:
            return _private(
                Response(
                    service.quote(
                        amount_minor=body.validated_data["amount_minor"],
                        kind=body.validated_data["kind"],
                    )
                )
            )
        payout = service.request_payout(
            organization_id=organization_id,
            actor_id=cast(User, request.user).id,
            amount_minor=body.validated_data["amount_minor"],
            kind=body.validated_data["kind"],
        )
        return _private(Response(PayoutSerializer(payout).data, status=status.HTTP_201_CREATED))


class AdminPayoutSettingsView(APIView):
    """GET/PUT /admin/payout-settings — instant payout fee, GST, minimum."""

    permission_classes = [IsAdminUser]

    @extend_schema(responses={200: PayoutSettingsSerializer}, operation_id="admin_payout_settings")
    def get(self, request: Request) -> Response:
        from .repositories import PayoutSettingsRepository

        return _private(Response(_settings_payload(PayoutSettingsRepository().singleton())))

    @extend_schema(
        request=PayoutSettingsSerializer,
        responses={200: PayoutSettingsSerializer},
        operation_id="admin_payout_settings_set",
    )
    def put(self, request: Request) -> Response:
        body = PayoutSettingsSerializer(data=request.data, partial=True)
        body.is_valid(raise_exception=True)
        row = build_wallet_service().update_settings(
            actor_id=cast(User, request.user).id, values=dict(body.validated_data)
        )
        return _private(Response(_settings_payload(row)))


class AdminPayoutListView(APIView):
    """GET /admin/wallet-payouts?status= — every payout request, newest first."""

    permission_classes = [IsAdminUser]

    @extend_schema(
        responses={200: AdminPayoutSerializer(many=True)}, operation_id="admin_wallet_payouts"
    )
    def get(self, request: Request) -> Response:
        rows = PayoutRequestRepository().list_all(request.query_params.get("status") or None)[:200]
        accounts = PayoutAccountRepository().list_all()[:200]
        return _private(
            Response(
                {
                    "data": AdminPayoutSerializer(rows, many=True).data,
                    "accounts": [
                        {
                            "organization_id": str(a.organization_id),
                            "organization_name": a.organization.name,
                            "status": a.status,
                            "rejection_reason": a.rejection_reason,
                            "submitted_at": a.submitted_at.isoformat(),
                        }
                        for a in accounts
                    ],
                }
            )
        )
