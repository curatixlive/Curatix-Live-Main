"""The three ways an organiser may approve a refund, as pure arithmetic."""

from typing import Any

import pytest

from apps.booking.refund_amounts import InvalidRefundAmount, refund_amount

# 1000.00 of tickets, 10.00 platform fee, 15.00 donation => 1025.00 charged.
BOOKING: dict[str, Any] = {
    "total_minor": 102_500,
    "platform_fee_minor": 1_000,
    "donation_minor": 1_500,
}


def test_full_returns_everything_but_the_donation():
    assert refund_amount(mode="full", **BOOKING) == 101_000


def test_tickets_keeps_the_platform_fee_and_the_donation():
    assert refund_amount(mode="tickets", **BOOKING) == 100_000


def test_partial_is_full_less_what_the_organiser_keeps():
    assert refund_amount(mode="partial", deduction_minor=25_000, **BOOKING) == 76_000


@pytest.mark.parametrize("deduction", [-1, 101_000, 500_000])
def test_partial_refuses_a_deduction_that_is_negative_or_leaves_nothing(deduction):
    with pytest.raises(InvalidRefundAmount):
        refund_amount(mode="partial", deduction_minor=deduction, **BOOKING)


def test_unknown_mode_is_refused():
    with pytest.raises(InvalidRefundAmount):
        refund_amount(mode="everything", **BOOKING)


@pytest.mark.parametrize("mode", ["full", "tickets", "partial"])
def test_a_booking_that_delivered_nothing_always_refunds_in_full(mode):
    assert refund_amount(mode=mode, delivered=False, deduction_minor=500, **BOOKING) == 102_500
