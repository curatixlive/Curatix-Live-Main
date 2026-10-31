"""Issue the buyer's GST invoice once a payment is confirmed."""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


def handle_payment_confirmed(payload: dict) -> None:
    from apps.payments.repositories import PaymentRepository
    from config.di import build_billing_service

    payment = PaymentRepository().get_with_event_owner(payload["payment_id"])
    if payment is None:
        return
    try:
        build_billing_service().issue_for_booking(payment.booking)
    except Exception:  # an invoice failure must never undo or fail a sale
        logger.exception("billing.invoice_failed", extra={"payment_id": payload["payment_id"]})


def email_invoice(invoice, booking) -> None:
    """Email the PDF to the buyer through the notification pipeline."""
    import base64

    from apps.notifications.models import NotificationType
    from config.di import build_notification_service

    from .invoice_pdf import build_invoice_pdf

    user = booking.user
    pdf = build_invoice_pdf(
        invoice,
        buyer_name=user.full_name or "",
        buyer_email=user.email,
        event_title=booking.event.title,
    )
    build_notification_service().notify(
        notification_type=NotificationType.GST_INVOICE,
        recipient=user.email,
        context={
            "name": user.full_name or "",
            "organiser_name": invoice.seller_legal_name,
            "gstin": invoice.seller_gstin,
            "event_title": booking.event.title,
            "invoice_number": invoice.number,
            "amount_display": f"₹{invoice.total_minor / 100:,.2f}",
            "issued_at": invoice.issued_at.strftime("%d %b %Y"),
            "pdf_b64": base64.b64encode(pdf).decode(),
        },
        dedupe_key=f"invoice:{invoice.id}:email",
    )
