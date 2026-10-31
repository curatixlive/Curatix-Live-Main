"""GST added on top of ticket prices, for an organiser whose billing profile
says prices exclude GST. The buyer fee is charged on tickets + GST."""

from __future__ import annotations

import pytest

from apps.billing.models import GstProfile
from apps.billing.repositories import GstProfileRepository


def _gst(event, **overrides):
    fields = {
        "has_gst": True,
        "gstin": "29ABCDE1234F1Z5",
        "legal_name": "Groove Collective LLP",
        "address": "1 MG Road",
        "state": "Karnataka",
        "gst_included": False,
        "add_gst_on_top": True,
        "gst_rate_bps": 1800,
    }
    fields.update(overrides)
    return GstProfile.objects.create(organization_id=event.organization_id, **fields)


@pytest.mark.django_db
def test_gst_is_added_and_the_fee_is_on_ticket_plus_gst(booking_service, event, buyer, make_tier):
    booking_service._gst_rates = GstProfileRepository()
    _gst(event)
    tier = make_tier(price_minor=50_000, quantity=10)

    booking = booking_service.create_booking(
        user_id=buyer.id, event_id=event.id, items=[{"ticket_type_id": tier.id, "quantity": 2}]
    ).booking

    assert booking.gst_amount_minor == 18_000  # 18% of 1,00,000
    assert booking.platform_fee_minor == 1_180  # 1% of 1,18,000, not of 1,00,000
    assert booking.total_amount_minor == 100_000 + 18_000 + 1_180
    # The organiser's share carries the GST they must remit.
    share = booking.total_amount_minor - booking.platform_fee_minor - booking.donation_amount_minor
    assert share == 118_000


@pytest.mark.django_db
@pytest.mark.parametrize(
    "overrides", [{"gst_included": True}, {"add_gst_on_top": False}, {"has_gst": False}]
)
def test_nothing_is_added_unless_gst_is_on_top(booking_service, event, buyer, make_tier, overrides):
    booking_service._gst_rates = GstProfileRepository()
    _gst(event, **overrides)
    tier = make_tier(price_minor=50_000, quantity=1)

    booking = booking_service.create_booking(
        user_id=buyer.id, event_id=event.id, items=[{"ticket_type_id": tier.id, "quantity": 1}]
    ).booking

    assert booking.gst_amount_minor == 0
    assert booking.total_amount_minor == 50_500


@pytest.mark.django_db
def test_a_donation_reprice_keeps_the_gst(booking_service, event, buyer, make_tier):
    booking_service._gst_rates = GstProfileRepository()
    _gst(event)
    tier = make_tier(price_minor=10_000, quantity=5)
    booking = booking_service.create_booking(
        user_id=buyer.id, event_id=event.id, items=[{"ticket_type_id": tier.id, "quantity": 1}]
    ).booking

    updated = booking_service.set_donation(
        booking_id=booking.id, actor_id=buyer.id, donation_minor=1_500
    )

    assert updated.gst_amount_minor == 1_800
    assert updated.total_amount_minor == 10_000 + 1_800 + 118 + 1_500
