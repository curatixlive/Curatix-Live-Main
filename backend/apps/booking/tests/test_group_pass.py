"""A group pass is bought by the OPTION chosen — a group of 2, a group of 5."""

from __future__ import annotations

import pytest

from apps.ticketing.models import TicketType

pytestmark = pytest.mark.django_db


@pytest.fixture
def pass_tier(make_tier) -> TicketType:
    tier = make_tier(name="Group Pass", price_minor=45_000, quantity=145)
    TicketType.objects.filter(pk=tier.pk).update(
        ticket_kind="group_pass",
        group_options=[
            {"id": "grp-a", "people": 2, "price_minor": 45_000, "quantity": 35},
            {"id": "grp-b", "people": 5, "price_minor": 100_000, "quantity": 15},
        ],
    )
    tier.refresh_from_db()
    return tier


def test_the_chosen_option_sets_the_price_and_the_seats(booking_service, buyer, event, pass_tier):
    result = booking_service.create_booking(
        user_id=buyer.id,
        event_id=event.id,
        items=[{"ticket_type_id": pass_tier.id, "quantity": 2, "group_option_id": "grp-b"}],
    )
    item = result.booking.items.get()
    assert item.unit_price_minor == 100_000
    assert item.group_option_id == "grp-b"
    pass_tier.refresh_from_db()
    assert pass_tier.reserved == 10  # two passes of five people


def test_no_option_falls_back_to_the_first(booking_service, buyer, event, pass_tier):
    result = booking_service.create_booking(
        user_id=buyer.id,
        event_id=event.id,
        items=[{"ticket_type_id": pass_tier.id, "quantity": 1}],
    )
    item = result.booking.items.get()
    assert (item.unit_price_minor, item.group_option_id) == (45_000, "grp-a")
