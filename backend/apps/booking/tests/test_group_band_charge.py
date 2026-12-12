"""What is CHARGED for a tier with group bands, through a real booking.

The picker shows "5 tickets pay the group-of-4 price". This pins that the
server charges exactly that, not merely that the pricing function agrees.
"""

from __future__ import annotations

import pytest

from apps.ticketing.models import TicketType

pytestmark = pytest.mark.django_db

BANDS = [
    {"min_quantity": 4, "price_minor": 9_000},
    {"min_quantity": 6, "price_minor": 8_000},
    {"min_quantity": 8, "price_minor": 7_000},
]


@pytest.fixture
def banded_tier(make_tier) -> TicketType:
    tier = make_tier(name="General", price_minor=10_000, quantity=100)
    TicketType.objects.filter(pk=tier.pk).update(group_bands=BANDS)
    tier.refresh_from_db()
    return tier


@pytest.mark.parametrize(
    ("quantity", "unit"),
    [
        (1, 10_000),
        (3, 10_000),
        (4, 9_000),
        (5, 9_000),  # between groups: the nearest SMALLER group's price
        (6, 8_000),
        (7, 8_000),
        (8, 7_000),
        (10, 7_000),  # above the largest group
    ],
)
def test_the_charge_uses_the_highest_group_reached(
    booking_service, buyer, event, banded_tier, quantity, unit
):
    result = booking_service.create_booking(
        user_id=buyer.id,
        event_id=event.id,
        items=[{"ticket_type_id": banded_tier.id, "quantity": quantity}],
    )
    item = result.booking.items.get()
    subtotal = quantity * unit
    assert item.unit_price_minor == unit
    booking = result.booking
    # The total is exactly the lines plus the fee (no donation, no coupon here).
    assert booking.total_amount_minor == subtotal + booking.platform_fee_minor
    assert booking.platform_fee_minor > 0
