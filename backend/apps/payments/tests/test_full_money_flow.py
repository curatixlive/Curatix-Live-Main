"""The whole organiser money chain, through the real HTTP entry points and the
DI-built services (fake payment + fake Cashfree vendor adapters):

GST profile -> booking priced with GST on top -> signed webhook -> ticket +
GST invoice in the organiser's name + wallet sale (pending) -> event ends ->
withdrawable -> instant payout with fee + GST -> paid.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.test import override_settings
from django.utils import timezone

from apps.billing.models import Invoice
from apps.booking.models import Booking, BookingStatus, Ticket
from apps.events.models import Event
from apps.notifications.models import NotificationLog, NotificationType
from apps.wallet.models import WalletEntry

from .test_api import _signed_captured


@pytest.mark.django_db
@override_settings(PAYOUTS_MODE="wallet")
def test_sale_to_payout_with_gst(
    api_client,
    buyer,
    organizer,
    organization,
    event,
    tier,
    token_for,
    django_capture_on_commit_callbacks,
):
    owner = api_client
    owner.credentials(HTTP_AUTHORIZATION=f"Bearer {token_for(organizer)}")
    r = owner.put(
        f"/api/v1/organizations/{organization.id}/billing",
        {
            "has_gst": True,
            "gstin": "27ABCDE1234F1Z5",
            "legal_name": "Payments Demo LLP",
            "address": "1 Linking Road, Mumbai",
            "state": "Maharashtra",
            "generate_invoices": True,
            "gst_included": False,
            "add_gst_on_top": True,
            "gst_rate_bps": 1800,
        },
        format="json",
    )
    assert r.status_code == 200
    kyc = owner.post(
        f"/api/v1/organizations/{organization.id}/wallet/kyc",
        {
            "account_holder": "Payments Demo",
            "account_number": "123456789012",
            "account_number_confirm": "123456789012",
            "ifsc": "HDFC0001234",
            "pan": "ABCDE1234F",
            "business_type": "LLP",
            "phone": "9876543210",
        },
        format="json",
    )
    assert kyc.status_code == 200, kyc.json()
    assert kyc.json()["status"] == "verified"
    owner.credentials()

    # Buyer books 2 x ₹500 with GST on top.
    owner.credentials(HTTP_AUTHORIZATION=f"Bearer {token_for(buyer)}")
    created = owner.post(
        "/api/v1/bookings",
        {"event_id": str(event.id), "items": [{"ticket_type_id": str(tier.id), "quantity": 2}]},
        format="json",
    )
    owner.credentials()
    assert created.status_code == 201, created.content
    booking = Booking.objects.get(pk=created.json()["booking"]["id"])
    assert booking.gst_amount_minor == 18_000
    assert created.json()["booking"]["gst"] == 18_000
    assert booking.total_amount_minor == 100_000 + 18_000 + booking.platform_fee_minor

    # The signed webhook pays it.
    body, sig = _signed_captured(booking.payment_order_id, booking.total_amount_minor)
    with django_capture_on_commit_callbacks(execute=True):
        paid = owner.post(
            "/api/v1/payments/webhook",
            data=body,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE=sig,
        )
    assert paid.status_code == 200
    booking.refresh_from_db()
    assert booking.status == BookingStatus.PAID
    assert Ticket.objects.filter(booking=booking).count() == 2

    invoice = Invoice.objects.get(booking=booking)
    assert invoice.seller_gstin == "27ABCDE1234F1Z5"
    assert (invoice.taxable_minor, invoice.gst_minor) == (100_000, 18_000)
    assert NotificationLog.objects.filter(
        type=NotificationType.GST_INVOICE, recipient=buyer.email
    ).exists()

    sale = WalletEntry.objects.get(organization=organization, kind="sale")
    assert sale.amount_minor == 118_000  # tickets + the GST they remit
    owner.credentials(HTTP_AUTHORIZATION=f"Bearer {token_for(organizer)}")
    wallet = owner.get(f"/api/v1/organizations/{organization.id}/wallet").json()
    assert wallet["balances"]["pending"] == 118_000
    assert wallet["balances"]["withdrawable"] == 0

    # The event ends: the money becomes withdrawable.
    ended = timezone.now() - timedelta(minutes=1)
    Event.objects.filter(pk=event.id).update(starts_at=ended - timedelta(hours=3), ends_at=ended)
    WalletEntry.objects.filter(pk=sale.pk).update(available_at=ended)
    wallet = owner.get(f"/api/v1/organizations/{organization.id}/wallet").json()
    assert wallet["balances"]["withdrawable"] == 118_000

    quote = owner.post(
        f"/api/v1/organizations/{organization.id}/wallet/payouts",
        {"amount_minor": 100_000, "kind": "instant", "preview": True},
        format="json",
    ).json()
    assert (quote["fee_minor"], quote["gst_minor"], quote["net_minor"]) == (500, 90, 99_410)

    with django_capture_on_commit_callbacks(execute=True):
        req = owner.post(
            f"/api/v1/organizations/{organization.id}/wallet/payouts",
            {"amount_minor": 100_000, "kind": "instant"},
            format="json",
        )
    assert req.status_code == 201
    wallet = owner.get(f"/api/v1/organizations/{organization.id}/wallet").json()
    assert wallet["payouts"][0]["status"] == "paid"
    assert wallet["payouts"][0]["net_minor"] == 99_410
    assert wallet["balances"]["withdrawable"] == 18_000

    # Withdrawing more than is left is refused.
    over = owner.post(
        f"/api/v1/organizations/{organization.id}/wallet/payouts",
        {"amount_minor": 50_000, "kind": "general"},
        format="json",
    )
    assert over.status_code == 422
