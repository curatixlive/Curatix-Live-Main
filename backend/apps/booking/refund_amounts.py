"""How much of a paid booking comes back, for each way an organiser may approve it.

Pure arithmetic on integer paise, so the decision screen, the approval check and
the executor all agree on one number and it can be tested without a database.

    full     everything the customer paid, less any donation (a donation is a gift)
    tickets  the ticket price only: the platform fee is kept, and so is the
             donation. This platform charges no separate gateway fee to the
             customer, so "fees" here means the platform fee.
    partial  `full` less an amount the organiser chooses to keep (`deduction`)
"""

from __future__ import annotations

FULL = "full"
TICKETS = "tickets"
PARTIAL = "partial"
MODES = (FULL, TICKETS, PARTIAL)


class InvalidRefundAmount(ValueError):
    """The chosen mode or deduction cannot produce a sensible refund."""


def refund_amount(
    *,
    mode: str,
    total_minor: int,
    platform_fee_minor: int,
    donation_minor: int,
    deduction_minor: int = 0,
    delivered: bool = True,
) -> int:
    """The amount to send back. `delivered` is False for a booking that never
    issued tickets: those refund in full, donation included, whatever the mode,
    because money kept for nothing delivered is the outcome payments prevents."""
    if mode not in MODES:
        raise InvalidRefundAmount(f"Unknown refund type: {mode}")
    if not delivered:
        return total_minor
    full = total_minor - donation_minor
    if mode == FULL:
        return full
    if mode == TICKETS:
        return max(0, min(full, total_minor - platform_fee_minor - donation_minor))
    if deduction_minor < 0:
        raise InvalidRefundAmount("The amount to keep cannot be negative.")
    if deduction_minor >= full:
        raise InvalidRefundAmount("The amount to keep must be less than the refundable total.")
    return full - deduction_minor
