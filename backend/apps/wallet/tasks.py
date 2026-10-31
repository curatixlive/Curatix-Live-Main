from __future__ import annotations

from core.tasks import register_task


@register_task("wallet.process_payout")
def process_payout(payload: dict) -> None:
    from config.di import build_wallet_service

    build_wallet_service().process_payout(payload["payout_id"])


@register_task("wallet.process_due_payouts")
def process_due_payouts(payload: dict) -> None:
    from config.di import build_wallet_service

    build_wallet_service().process_due(limit=int(payload.get("limit", 100)))


@register_task("wallet.assign_splits")
def assign_splits(payload: dict) -> None:
    from config.di import build_wallet_service

    build_wallet_service().assign_pending_splits(limit=int(payload.get("limit", 100)))


@register_task("wallet.refresh_kyc")
def refresh_kyc(payload: dict) -> None:
    from config.di import build_wallet_service

    build_wallet_service().refresh_pending_kyc(limit=int(payload.get("limit", 100)))
