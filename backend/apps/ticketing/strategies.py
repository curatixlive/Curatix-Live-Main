"""Reservation strategy (Strategy pattern) — encapsulates HOW a reserve/
release/confirm decision is made and enforced, so it's pluggable and unit-
testable in isolation from the service that orchestrates events/caches.

The one real strategy today is `RowLockReservationStrategy`: a pessimistic
per-tier row lock. It assumes it runs INSIDE a transaction (the service's
UnitOfWork provides one) — that's what makes `SELECT ... FOR UPDATE`
serialise concurrent reserves. The decision is ALWAYS taken from the freshly
locked row, never from any cache (the module's headline rule).

"The decision" is BOTH decisions: how many seats are left, and what they
cost. Sale-phase pricing depends on `sold + reserved`, the very counters the
lock exists to serialise — so reading the price anywhere else (the display
cache, the caller's pre-lock read of the tier) is how two people racing for
the last seat of a phase both get its price.

Each method keeps the locked section minimal: lock one row, check, write the
counters back, return. No I/O, no cross-table work, nothing slow happens
while the lock is held — contention during a ticket rush stays low. The one
extra statement `reserve` makes is the tier's phase schedule: a single
indexed child SELECT (see `TicketTypeRepository.phases_for_pricing`).
"""

from __future__ import annotations

import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime

from django.utils import timezone

from .exceptions import (
    BelowMinPerOrderError,
    ExceedsMaxPerOrderError,
    SaleClosedError,
    SaleNotStartedError,
    SoldOutError,
    TicketTypeNotFoundError,
)
from .pricing import decide_unit_price, group_bands_from_rows
from .repositories import TicketTypeRepository


@dataclass(frozen=True)
class ReservationOutcome:
    """What the locked section decided.

    `unit_price_minor` / `phase_name` are the PRICE half of that decision and
    are populated by `reserve` ONLY — the caller (booking) records both on
    the order, so the amount billed (and the phase it was billed under) is
    the one this lock computed and not a number read separately before or
    after it. `phase_name` is `None` when the order billed at face price.

    `release`/`confirm_sold` leave them `None`: they decide no price, and
    restating the tier's current one there would invite a caller to bill from
    a number nothing decided.
    """

    ticket_type_id: uuid.UUID
    event_id: uuid.UUID
    quantity: int
    available_after: int
    became_sold_out: bool
    unit_price_minor: int | None = None
    phase_name: str | None = None
    #: The GROUP BAND's `min_quantity`, when a band priced this line.
    #:
    #: Beside `phase_name` rather than folded into it, because they are
    #: different things and the booking records them in different columns —
    #: putting a band's size into `phase_name` would make every consumer of
    #: that column read it as a sale phase. Exactly one of the two is ever
    #: set: the buyer pays the lower of the two prices, and only the winner
    #: is named.
    group_min_quantity: int | None = None
    group_option_id: str = ""
    attendee_seats: int = 0
    gender: str = ""


class ReservationStrategy(ABC):
    @abstractmethod
    def reserve(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        now: datetime | None = None,
        gender: str = "",
        presale_access: bool = False,
        group_option_id: str = "",
    ) -> ReservationOutcome: ...

    @abstractmethod
    def release(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        group_option_id: str = "",
    ) -> ReservationOutcome: ...

    @abstractmethod
    def confirm_sold(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        group_option_id: str = "",
    ) -> ReservationOutcome: ...

    @abstractmethod
    def return_sold(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
    ) -> ReservationOutcome: ...


class RowLockReservationStrategy(ReservationStrategy):
    def __init__(self, *, ticket_types: TicketTypeRepository) -> None:
        self._ticket_types = ticket_types

    def _lock(self, ticket_type_id: uuid.UUID | str):
        tt = self._ticket_types.lock_for_update(ticket_type_id)
        if tt is None:
            raise TicketTypeNotFoundError(str(ticket_type_id))
        return tt

    def reserve(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        now: datetime | None = None,
        gender: str = "",
        presale_access: bool = False,
        group_option_id: str = "",
    ) -> ReservationOutcome:
        now = now or timezone.now()
        tt = self._lock(ticket_type_id)

        # Sale window — closed sales can't be reserved against.
        if tt.sale_start is not None and now < tt.sale_start:
            # Early access: a buyer with access (decided by booking, never by the
            # client) may buy from `presale_starts_at` until general sales open.
            early = (
                presale_access and tt.presale_starts_at is not None and now >= tt.presale_starts_at
            )
            if not early:
                raise SaleNotStartedError()
        if tt.sale_end is not None and now > tt.sale_end:
            raise SaleClosedError()
        # Per-order floor & cap (for Group Pass, enforced on number of group bookings).
        min_allowed = getattr(tt, "min_per_order", 1) or 1
        if quantity < min_allowed:
            raise BelowMinPerOrderError(min_allowed)
        if quantity > tt.max_per_order:
            raise ExceedsMaxPerOrderError(tt.max_per_order)

        # Group Pass: check specific group option capacity & charge per group booking,
        # consuming `quantity * opt['people']` attendee seats in `tt.reserved`.
        if getattr(tt, "ticket_kind", "general") == "group_pass" and tt.group_options:
            options = [dict(opt) for opt in tt.group_options]
            target_idx = 0
            if group_option_id:
                found = next(
                    (i for i, opt in enumerate(options) if str(opt.get("id")) == group_option_id),
                    None,
                )
                if found is None:
                    raise SoldOutError(0)
                target_idx = found
            opt = options[target_idx]
            opt_avail = int(opt["quantity"]) - int(opt.get("sold", 0)) - int(opt.get("reserved", 0))
            if quantity > opt_avail:
                raise SoldOutError(max(0, opt_avail))
            people = int(opt["people"])
            attendee_delta = quantity * people
            available_attendees = tt.quantity - tt.sold - tt.reserved
            if attendee_delta > available_attendees:
                raise SoldOutError(max(0, available_attendees // people))
            opt["reserved"] = int(opt.get("reserved", 0)) + quantity
            options[target_idx] = opt
            tt.group_options = options
            tt.reserved += attendee_delta
            self._ticket_types.save_counts(tt)
            available_after = tt.quantity - tt.sold - tt.reserved
            return ReservationOutcome(
                ticket_type_id=tt.id,
                event_id=tt.event_id,
                quantity=quantity,
                available_after=available_after,
                became_sold_out=available_after == 0,
                unit_price_minor=int(opt["price_minor"]),
                phase_name=None,
                group_min_quantity=None,
                group_option_id=str(opt["id"]),
                attendee_seats=attendee_delta,
                gender="",
            )

        # Availability — decided from the LOCKED row, never a cache.
        available = tt.quantity - tt.sold - tt.reserved
        if quantity > available:
            raise SoldOutError(available)

        # THE PRICE DECISION — same locked row, same critical section, and
        # taken BEFORE the counters move, because a phase's cumulative
        # threshold counts seats already committed, not this order's. Two
        # buyers racing for a phase's last seat serialise here, so the second
        # one sees the first one's hold and pays the next price. Loading the
        # schedule is the ONE extra statement the locked section allows — a
        # single indexed child SELECT, from the same repository whose write
        # side serialises schedule edits on this very row lock.
        # The bands ride on the locked row itself (`_LOCK_FIELDS`), so adding
        # group pricing costs the critical section NOTHING — the phase
        # schedule is still the one extra statement it allows.
        # SELF-DECLARED GENDER PRICE, from the same locked row: the face price a
        # buyer who named a gender is quoted. No gender, an unknown one, or a tier
        # with no price for it leaves the normal price — never an error, because
        # picking nothing is a legitimate answer.
        gender_prices = tt.gender_prices or {}
        applied_gender = gender if gender in gender_prices else ""
        face_price = int(gender_prices[applied_gender]) if applied_gender else tt.price_minor
        priced = decide_unit_price(
            price_minor=face_price,
            phases=self._ticket_types.phases_for_pricing(tt.id),
            bands=group_bands_from_rows(tt.group_bands),
            quantity=quantity,
            sold=tt.sold,
            reserved=tt.reserved,
            now=now,
        )

        tt.reserved += quantity
        self._ticket_types.save_counts(tt)  # CHECK constraint backstops oversell

        available_after = tt.quantity - tt.sold - tt.reserved
        return ReservationOutcome(
            ticket_type_id=tt.id,
            event_id=tt.event_id,
            quantity=quantity,
            available_after=available_after,
            became_sold_out=available_after == 0,
            unit_price_minor=priced.price_minor,
            phase_name=priced.phase_name,
            group_min_quantity=priced.group_min_quantity,
            gender=applied_gender,
        )

    def release(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        group_option_id: str = "",
    ) -> ReservationOutcome:
        tt = self._lock(ticket_type_id)

        if getattr(tt, "ticket_kind", "general") == "group_pass" and tt.group_options:
            options = [dict(opt) for opt in tt.group_options]
            target_idx = next(
                (i for i, opt in enumerate(options) if str(opt.get("id")) == group_option_id),
                0,
            )
            opt = options[target_idx]
            opt_reserved = int(opt.get("reserved", 0))
            people = int(opt.get("people") or 1)
            bookings_released = (
                min(quantity, opt_reserved)
                if group_option_id
                else min(quantity // people or quantity, opt_reserved)
            )
            attendees_released = min(bookings_released * people, tt.reserved)
            opt["reserved"] = max(0, opt_reserved - bookings_released)
            options[target_idx] = opt
            tt.group_options = options
            tt.reserved -= attendees_released
            self._ticket_types.save_counts(tt)
            available_after = tt.quantity - tt.sold - tt.reserved
            return ReservationOutcome(
                ticket_type_id=tt.id,
                event_id=tt.event_id,
                quantity=bookings_released,
                available_after=available_after,
                became_sold_out=False,
                group_option_id=str(opt.get("id") or ""),
                attendee_seats=attendees_released,
            )

        # Clamp to what's actually reserved so a duplicate release (a retry, or
        # booking releasing an already-expired hold) is a safe no-op rather than
        # a CHECK violation. Exactly-once accounting is the caller's job.
        released = min(quantity, tt.reserved)
        tt.reserved -= released
        self._ticket_types.save_counts(tt)

        available_after = tt.quantity - tt.sold - tt.reserved
        return ReservationOutcome(
            ticket_type_id=tt.id,
            event_id=tt.event_id,
            quantity=released,
            available_after=available_after,
            became_sold_out=False,  # releasing only frees capacity
        )

    def confirm_sold(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        group_option_id: str = "",
    ) -> ReservationOutcome:
        tt = self._lock(ticket_type_id)

        if getattr(tt, "ticket_kind", "general") == "group_pass" and tt.group_options:
            options = [dict(opt) for opt in tt.group_options]
            target_idx = next(
                (i for i, opt in enumerate(options) if str(opt.get("id")) == group_option_id),
                0,
            )
            opt = options[target_idx]
            opt_reserved = int(opt.get("reserved", 0))
            people = int(opt.get("people") or 1)
            bookings_moved = (
                min(quantity, opt_reserved)
                if group_option_id
                else min(quantity // people or quantity, opt_reserved)
            )
            attendees_moved = min(bookings_moved * people, tt.reserved)
            opt["reserved"] = max(0, opt_reserved - bookings_moved)
            opt["sold"] = int(opt.get("sold", 0)) + bookings_moved
            options[target_idx] = opt
            tt.group_options = options
            tt.reserved -= attendees_moved
            tt.sold += attendees_moved
            self._ticket_types.save_counts(tt)
            available_after = tt.quantity - tt.sold - tt.reserved
            return ReservationOutcome(
                ticket_type_id=tt.id,
                event_id=tt.event_id,
                quantity=bookings_moved,
                available_after=available_after,
                became_sold_out=False,
                group_option_id=str(opt.get("id") or ""),
                attendee_seats=attendees_moved,
            )

        # Move reserved -> sold. Clamp to reserved so a retried confirm can't
        # double-count sold (availability is unchanged by this move).
        moved = min(quantity, tt.reserved)
        tt.reserved -= moved
        tt.sold += moved
        self._ticket_types.save_counts(tt)

        available_after = tt.quantity - tt.sold - tt.reserved
        return ReservationOutcome(
            ticket_type_id=tt.id,
            event_id=tt.event_id,
            quantity=moved,
            available_after=available_after,
            became_sold_out=False,  # a confirm never lowers availability
        )

    def return_sold(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
    ) -> ReservationOutcome:
        """A SOLD seat comes back: a refunded ticket was voided, so the seat is
        free to sell again. Clamped to `sold`, so a retried refund cannot push
        the counter negative.

        Group-pass tiers are left alone. Their `sold` counts attendees through
        per-option bookkeeping that a bare quantity cannot reverse correctly,
        and putting that figure out by one is worse than a seat that stays
        counted. They keep the old behaviour (the seat is not returned).
        """
        tt = self._lock(ticket_type_id)
        if getattr(tt, "ticket_kind", "general") == "group_pass":
            return ReservationOutcome(
                ticket_type_id=tt.id,
                event_id=tt.event_id,
                quantity=0,
                available_after=tt.quantity - tt.sold - tt.reserved,
                became_sold_out=False,
            )
        returned = min(quantity, tt.sold)
        tt.sold -= returned
        self._ticket_types.save_counts(tt)
        return ReservationOutcome(
            ticket_type_id=tt.id,
            event_id=tt.event_id,
            quantity=returned,
            available_after=tt.quantity - tt.sold - tt.reserved,
            became_sold_out=False,
        )
