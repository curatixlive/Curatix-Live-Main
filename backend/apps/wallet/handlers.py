"""Fill the wallet ledger from the money path's domain events."""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


def handle_payment_confirmed(payload: dict) -> None:
    """A paid booking: the organiser's share (ticket money, after the buyer's
    fee and any donation, which are not theirs) becomes a pending sale."""
    from apps.payments.repositories import PaymentRepository
    from config.di import build_wallet_service

    payment = PaymentRepository().get_with_event_owner(payload["payment_id"])
    if payment is None:
        logger.warning("wallet.confirmed.payment_missing", extra=payload)
        return
    booking = payment.booking
    share = booking.total_amount_minor - booking.platform_fee_minor - booking.donation_amount_minor
    build_wallet_service().record_sale(
        payment_id=payment.id, booking=booking, event=booking.event, organizer_share_minor=share
    )


def handle_payment_refunded(payload: dict) -> None:
    from apps.payments.repositories import PaymentRepository
    from config.di import build_wallet_service

    payment = PaymentRepository().get_with_event_owner(payload["payment_id"])
    if payment is None:
        logger.warning("wallet.refunded.payment_missing", extra=payload)
        return
    booking = payment.booking
    build_wallet_service().record_refund(
        reference=str(payload.get("refund_id") or payment.id),
        booking=booking,
        event=booking.event,
        refund_minor=int(payload.get("amount_minor") or payment.amount_minor),
    )
