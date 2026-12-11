"""Ticketing business rules: organizer tier CRUD (including the named
sale-phase schedule), plus the reservation primitives (`reserve` /
`release` / `confirm_sold`) that the `booking` module calls.

THE RESERVATION CONTRACT (see CLAUDE.md for the canonical version):

- Each primitive is ONE transaction that takes a per-tier row lock, checks
  the invariant + sale window + max-per-order against the freshly locked
  row (never a cache), writes the counters back, and commits. The DB CHECK
  constraint backstops the invariant even against a buggy caller.
- They open a `UnitOfWork` internally, so a caller (booking) that wraps them
  in its own `UnitOfWork` gets them as savepoints — reserve rolls back with
  the caller's order if that fails. The caller MUST keep its transaction
  short (no payment call while the lock is held).
- `release`/`confirm_sold` clamp to the currently-reserved amount, so a
  retry is a safe no-op; exactly-once accounting is the caller's job.
- `reserve` also decides the PRICE under that same lock (the active sale
  phase, or face price) and returns it as `ReservationOutcome.
  unit_price_minor` + `phase_name`. That is the number to bill — see
  `pricing.py`.

Schedule edits and reserves share the same serialisation point: EVERY tier
edit — including a phases-only one — goes through the version-bump UPDATE on
the tier row, and the phase delete+recreate runs in that same transaction.
The UPDATE waits on any in-flight reserve's row lock, and any later reserve
waits on the edit's — so a locked reserve can never price against a
half-replaced schedule.

Availability display (cache + the event's denormalized from_price/
tickets_available) is refreshed AFTER commit, outside the lock — display is
allowed to lag by a cache TTL; the reserve decision never is.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime

from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.events.exceptions import EventNotFoundError
from apps.events.repositories import EventRepository
from core.audit import record_audit
from core.events import TICKET_TYPE_ADDED, TICKET_TYPE_SOLD_OUT, TICKET_TYPE_UPDATED
from core.unit_of_work import UnitOfWork

from .exceptions import (
    InvalidGroupBandsError,
    InvalidGroupOptionsError,
    InvalidPhaseScheduleError,
    InvalidReservationQuantityError,
    InvalidTicketAccessError,
    NotTicketTypeOwnerError,
    PhasePriceAbovePriceError,
    QuantityBelowCommittedError,
    SlotNotFoundError,
    StaleTicketTypeVersionError,
    TicketTypeInUseError,
    TicketTypeNotFoundError,
)
from .models import PricingChangeKind, PricingFeature, TicketType
from .repositories import PricingHistoryRepository, TicketTypeRepository
from .strategies import ReservationOutcome, ReservationStrategy

logger = logging.getLogger(__name__)

_EDITABLE_TIER_FIELDS = (
    "name",
    "ticket_kind",
    "price_minor",
    "quantity",
    "sale_start",
    "presale_starts_at",
    "sale_end",
    "min_per_order",
    "max_per_order",
    # Content, not inventory. None of these three can affect what is sold —
    # they are what the panel READS — so they ride the same optimistic-locked
    # UPDATE as everything else here with no extra rule.
    "description",
    "extended_description",
    "perks",
    "position",
    # Ticket access & Group Pass configuration & Buyer info requirements.
    "access_scope",
    "selected_dates",
    "selected_slot_ids",
    "group_options",
    "buyer_info_config",
    "group_bands",
    "gender_prices",
)

MAX_PHASES = 5

#: The same handful `MAX_PHASES` allows, for the same reason: group pricing is
#: a few named steps ("pairs", "groups of four"), not a curve.
MAX_GROUP_BANDS = 5


def _validate_ticket_creation_rules(
    *,
    event_id,
    ticket_kind: str,
    price_minor: int,
    quantity: int,
    min_per_order: int,
    max_per_order: int,
    access_scope: str,
    selected_dates: list[str],
    selected_slot_ids: list[str],
    group_options: list[dict],
    existing_group_options: list[dict] | None = None,
) -> tuple[int, int, list[dict]]:
    """Enforce Group Pass, Free Entry, order limits, and schedule access rules.

    Returns resolved `(price_minor, quantity, normalized_group_options)`.
    """
    from core.errors import InvalidInputError

    if min_per_order < 1:
        raise InvalidInputError("Minimum per order must be at least 1.")
    if max_per_order < min_per_order:
        raise InvalidInputError("Maximum per order cannot be less than minimum per order.")

    if ticket_kind == "free_entry" and price_minor != 0:
        raise InvalidInputError("Free Entry tickets must always have a price of ₹0.")

    resolved_price = price_minor
    resolved_quantity = quantity
    normalized_options: list[dict] = []

    if ticket_kind == "group_pass":
        if not group_options:
            raise InvalidGroupOptionsError("Group Pass requires at least one group option.")
        existing_map = {
            str(opt.get("id")): opt for opt in (existing_group_options or []) if opt.get("id")
        }
        for raw_opt in group_options:
            opt_id = str(raw_opt.get("id") or f"grp-{uuid.uuid4().hex[:12]}")
            people = int(raw_opt.get("people") or 0)
            opt_price = int(raw_opt.get("price_minor") or 0)
            opt_qty = int(raw_opt.get("quantity") or 0)
            if people < 1:
                raise InvalidGroupOptionsError("People per group must be at least 1.")
            if opt_price < 0:
                raise InvalidGroupOptionsError("Group ticket price cannot be negative.")
            if opt_qty < 1:
                raise InvalidGroupOptionsError(
                    "Group tickets available must be at least 1 for every option."
                )
            prev = existing_map.get(opt_id, {})
            sold = int(prev.get("sold") or 0)
            reserved = int(prev.get("reserved") or 0)
            if opt_qty < sold + reserved:
                raise QuantityBelowCommittedError()
            normalized_options.append(
                {
                    "id": opt_id,
                    "people": people,
                    "price_minor": opt_price,
                    "quantity": opt_qty,
                    "sold": sold,
                    "reserved": reserved,
                }
            )
        resolved_quantity = sum(opt["people"] * opt["quantity"] for opt in normalized_options)
        resolved_price = min(opt["price_minor"] for opt in normalized_options)

    if access_scope == "selected_dates":
        if not selected_dates:
            raise InvalidTicketAccessError("Select at least one event date.")
        from apps.events.repositories import EventDateRepository, EventSlotRepository

        configured_dates = {
            row.event_date.isoformat() for row in EventDateRepository().list_for_event(event_id)
        }
        if not configured_dates:
            # Fall back to event slots or schedule_config when EventDate rows
            # were not materialized yet
            slots = EventSlotRepository().list_for_event(event_id, active_only=False)
            for s in slots:
                configured_dates.add(s.starts_at.date().isoformat())
        if configured_dates:
            unknown = [d for d in selected_dates if d not in configured_dates]
            if unknown:
                raise InvalidTicketAccessError(
                    f"Selected dates must exist in the saved schedule: {', '.join(unknown)}"
                )

    elif access_scope == "selected_sessions":
        if not selected_slot_ids:
            raise InvalidTicketAccessError("Select at least one session.")
        from apps.events.repositories import EventSlotRepository

        event_slot_ids = {
            str(s.id) for s in EventSlotRepository().list_for_event(event_id, active_only=False)
        }
        unknown_slots = [sid for sid in selected_slot_ids if str(sid) not in event_slot_ids]
        if unknown_slots:
            raise InvalidTicketAccessError(
                "One or more selected sessions do not belong to this event's saved schedule."
            )

    return resolved_price, resolved_quantity, normalized_options


def _validate_presale(presale_starts_at: datetime | None, sale_start: datetime | None) -> None:
    """A pre-sale is early access to a sale that opens LATER, so it needs that
    later date and must come before it. Without a general sale date there is
    nothing for it to be early for."""
    from core.errors import InvalidInputError

    if presale_starts_at is None:
        return
    if sale_start is None:
        raise InvalidInputError("Set when general sales open before adding a pre-sale.")
    if presale_starts_at >= sale_start:
        raise InvalidInputError("The pre-sale must start before general sales open.")


def _validate_gender_prices(gender_prices: dict | None) -> None:
    from core.errors import InvalidInputError

    for key, price in (gender_prices or {}).items():
        if key not in ("male", "female"):
            raise InvalidInputError("Gender prices can be set for male and female only.")
        if not isinstance(price, int) or isinstance(price, bool) or price < 0:
            raise InvalidInputError("A gender price must be a whole number of paise.")


def _validate_group_bands(
    bands: list[dict], *, face_price_minor: int, max_per_order: int | None
) -> None:
    """The band list's structural rules, enforced in the SERVICE.

    A JSON column cannot carry a CHECK constraint comparing a band's price to
    the tier's own `price_minor`, so — exactly as with the phase schedule —
    this is the only writer-side guard, and `pricing._eligible_bands` repeats
    the never-overcharge floor at the charge path because a guard one writer
    honours is not defense in depth.

    - max 5 bands, per `MAX_GROUP_BANDS`;
    - `min_quantity` at least 2 — a band at 1 is the face price wearing a
      label, and would apply to every single-ticket order;
    - each price at or below the face price — a "discount" dearer than the
      normal price would OVERCHARGE every group that hit it;
    - `min_quantity` strictly increasing, so the "largest band the order
      reaches" rule has exactly one answer per order size;
    - prices NON-INCREASING as the group grows — a bigger group paying more
      per head is not a group discount, and would make buying six cost more
      than buying four;
    - every `min_quantity` within `max_per_order` — a band nobody can reach
      because the tier refuses that many tickets is a control that can never
      fire, and both numbers live on the same row so this is checkable.
    """
    if len(bands) > MAX_GROUP_BANDS:
        raise InvalidGroupBandsError(
            f"A ticket type can have at most {MAX_GROUP_BANDS} group prices."
        )
    previous_min: int | None = None
    previous_price: int | None = None
    for band in bands:
        minimum = band["min_quantity"]
        price = band["price_minor"]
        if minimum < 2:
            raise InvalidGroupBandsError(
                "A group price starts at 2 tickets or more — one ticket is the normal price."
            )
        if price > face_price_minor:
            raise InvalidGroupBandsError(
                "A group price cannot be higher than the ticket's normal price."
            )
        if previous_min is not None and minimum <= previous_min:
            raise InvalidGroupBandsError(
                "Each group price has to start at a larger group than the one before it."
            )
        if previous_price is not None and price > previous_price:
            raise InvalidGroupBandsError(
                "A larger group cannot pay more per ticket than a smaller one."
            )
        if max_per_order is not None and minimum > max_per_order:
            raise InvalidGroupBandsError(
                f"This ticket allows at most {max_per_order} per order, so a group price "
                f"starting at {minimum} could never apply."
            )
        previous_min = minimum
        previous_price = price


def _validate_phase_schedule(phases: list[dict], *, face_price_minor: int) -> None:
    """The schedule's structural rules, enforced HERE (not only in the
    serializer) because a service caller deserves the domain error. Each
    phase dict carries `name` / `price_minor` / `ends_at` / `quantity`; array
    order is position.

    - max 5 phases — a schedule is a handful of named steps, not a curve;
    - names non-blank — an unnamed phase can't be shown or recorded;
    - each price at or below the face price — a "phase" dearer than the
      normal price would silently OVERCHARGE every buyer who hits it;
    - prices NON-DECREASING across positions — earlier is cheaper; a later
      cheaper phase would mean the straddle rule (see pricing.py) bills a
      straddling order MORE than the phase it fell out of promised;
    - at least one bound per phase — a phase with no deadline and no
      threshold never ends, so everything after it is unreachable decoration.
    """
    if len(phases) > MAX_PHASES:
        raise InvalidPhaseScheduleError(f"A ticket type can have at most {MAX_PHASES} sale phases.")
    previous_price: int | None = None
    for phase in phases:
        if not str(phase.get("name") or "").strip():
            raise InvalidPhaseScheduleError("Every sale phase needs a name.")
        price = phase["price_minor"]
        if price > face_price_minor:
            raise PhasePriceAbovePriceError()
        if previous_price is not None and price < previous_price:
            raise InvalidPhaseScheduleError(
                "Sale phase prices can't decrease from one phase to the next."
            )
        previous_price = price
        if phase.get("ends_at") is None and phase.get("quantity") is None:
            raise InvalidPhaseScheduleError(
                "Every sale phase needs an end time or a seat threshold (or both)."
            )


class TicketingService:
    def __init__(
        self,
        *,
        ticket_types: TicketTypeRepository,
        events: EventRepository,
        reservation: ReservationStrategy,
        history: PricingHistoryRepository | None = None,
    ) -> None:
        self._ticket_types = ticket_types
        self._events = events
        self._reservation = reservation
        # Optional so the many tests that build this service by hand keep
        # working; `config.di` always passes one.
        self._history = history or PricingHistoryRepository()

    # --- display-refresh helpers (run AFTER commit, outside the lock) -------

    def _sync_event_denormals(self, event_id: uuid.UUID | str) -> None:
        """Recompute the event's from_price / tickets_available from the
        authoritative tier rows and invalidate the event's public caches so
        the fast events read path reflects the change."""
        from apps.events.selectors import invalidate_event_caches

        agg = self._ticket_types.aggregate_event_availability(event_id)
        self._events.set_ticketing_fields(
            event_id=event_id,
            from_price_minor=agg["from_price_minor"],
            tickets_available=agg["tickets_available"],
        )
        invalidate_event_caches(event_id)

    def _invalidate_tiers_display(self, event_id: uuid.UUID | str) -> None:
        from .selectors import invalidate_event_tiers_cache

        invalidate_event_tiers_cache(event_id)

    def _after_availability_change(self, event_id: uuid.UUID | str) -> None:
        self._sync_event_denormals(event_id)
        self._invalidate_tiers_display(event_id)

    # --- organizer commands ------------------------------------------------

    def create_ticket_type(
        self,
        *,
        event_id: uuid.UUID | str,
        actor_id: uuid.UUID | str,
        name: str,
        price_minor: int,
        quantity: int,
        sale_start: datetime | None = None,
        presale_starts_at: datetime | None = None,
        sale_end: datetime | None = None,
        min_per_order: int = 1,
        max_per_order: int = 10,
        ticket_kind: str = "general",
        extended_description: str = "",
        access_scope: str = "all_dates",
        selected_dates: list[str] | None = None,
        selected_slot_ids: list[str] | None = None,
        group_options: list[dict] | None = None,
        buyer_info_config: dict | None = None,
        phases: list[dict] | None = None,
        slot_id: uuid.UUID | str | None = None,
        description: str = "",
        perks: list[str] | None = None,
        position: int = 0,
        group_bands: list[dict] | None = None,
        gender_prices: dict | None = None,
    ) -> TicketType:
        event = self._events.get_active_for_write(event_id)
        if event is None:
            raise EventNotFoundError(str(event_id))
        if str(event.organization.owner_id) != str(actor_id):
            raise NotTicketTypeOwnerError()
        _validate_presale(presale_starts_at, sale_start)
        _validate_gender_prices(gender_prices)
        resolved_price, resolved_quantity, normalized_options = _validate_ticket_creation_rules(
            event_id=event.id,
            ticket_kind=ticket_kind or "general",
            price_minor=price_minor,
            quantity=quantity,
            min_per_order=min_per_order,
            max_per_order=max_per_order,
            access_scope=access_scope or "all_dates",
            selected_dates=list(selected_dates or []),
            selected_slot_ids=list(selected_slot_ids or []),
            group_options=list(group_options or []),
        )
        if phases:
            _validate_phase_schedule(phases, face_price_minor=resolved_price)
        if group_bands:
            _validate_group_bands(
                group_bands, face_price_minor=resolved_price, max_per_order=max_per_order
            )
        if slot_id is not None:
            # Scoped by EVENT, not just by id. Without this an organiser could
            # attach their tier to somebody else's session — and every counter
            # on this row would then be sold against a show they do not run.
            from apps.events.repositories import EventSlotRepository

            if EventSlotRepository().get_for_event(event.id, slot_id) is None:
                raise SlotNotFoundError(str(slot_id))

        with UnitOfWork() as uow:
            tt = self._ticket_types.create(
                event_id=event_id,
                name=name,
                ticket_kind=ticket_kind or "general",
                price_minor=resolved_price,
                quantity=resolved_quantity,
                sale_start=sale_start,
                presale_starts_at=presale_starts_at,
                sale_end=sale_end,
                min_per_order=min_per_order,
                max_per_order=max_per_order,
                slot_id=slot_id,
                description=description.strip(),
                extended_description=extended_description.strip(),
                perks=perks or [],
                position=position,
                group_bands=group_bands or [],
                gender_prices=gender_prices or {},
                access_scope=access_scope or "all_dates",
                selected_dates=list(selected_dates or []),
                selected_slot_ids=list(selected_slot_ids or []),
                group_options=normalized_options,
                buyer_info_config=dict(buyer_info_config or {}),
            )
            if phases:
                self._ticket_types.set_phases(ticket_type_id=tt.id, phases=phases)
            self._record_creation_history(tt, has_phases=bool(phases), has_bands=bool(group_bands))
            uow.publish(
                TICKET_TYPE_ADDED,
                {"ticket_type_id": str(tt.id), "event_id": str(event_id), "name": tt.name},
                aggregate_id=str(tt.id),
            )
            record_audit(
                actor_id=str(actor_id),
                action="ticket_type.created",
                target_type="ticket_type",
                target_id=str(tt.id),
            )
            transaction.on_commit(lambda: self._after_availability_change(event_id))

        logger.info("ticket_type_created", extra={"ticket_type_id": str(tt.id)})
        return tt

    def delete_ticket_type(
        self, *, ticket_type_id: uuid.UUID | str, actor_id: uuid.UUID | str
    ) -> None:
        """Remove a ticket type nothing has been sold, held or issued against.

        A mistake in a ticket used to be permanent: a saved tier could be edited
        and never deleted, on the grounds that it might have sales. That is true
        of a tier with sales and false of the common case — a typo, or a tier
        added by accident — so the rule is now what it was always protecting:
        a tier something refers to stays.
        """
        tt = self._ticket_types.get_with_event_owner(ticket_type_id)
        if tt is None:
            raise TicketTypeNotFoundError(str(ticket_type_id))
        if str(tt.event.organization.owner_id) != str(actor_id):
            raise NotTicketTypeOwnerError()
        event_id = tt.event_id

        with UnitOfWork():
            if not self._ticket_types.soft_delete_if_unused(ticket_type_id):
                raise TicketTypeInUseError()
            record_audit(
                actor_id=str(actor_id),
                action="ticket_type.deleted",
                target_type="ticket_type",
                target_id=str(ticket_type_id),
            )
            transaction.on_commit(lambda: self._after_availability_change(event_id))

    def update_ticket_type(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        actor_id: uuid.UUID | str,
        expected_version: int,
        changes: dict,
    ) -> TicketType:
        tt = self._ticket_types.get_with_event_owner(ticket_type_id)
        if tt is None:
            raise TicketTypeNotFoundError(str(ticket_type_id))
        if str(tt.event.organization.owner_id) != str(actor_id):
            raise NotTicketTypeOwnerError()

        # `phases` is not a tier column — it is the schedule replacement,
        # applied in the SAME transaction as the version-bump UPDATE below.
        # `None` means "not in this PATCH"; an empty list clears the schedule.
        phases: list[dict] | None = changes.get("phases")
        applied = {k: v for k, v in changes.items() if k in _EDITABLE_TIER_FIELDS}
        # Fast pre-check against the currently-known committed count; the CHECK
        # constraint is the race-proof backstop for a reserve that sneaks in
        # between this read and the update below.
        if "quantity" in applied and applied["quantity"] < (tt.sold + tt.reserved):
            raise QuantityBelowCommittedError()
        # Face price and schedule are both editable and either may be absent
        # from this PATCH, so the price rules are checked against the MERGED
        # row — cutting the face price below an existing phase's price is the
        # same error as submitting a phase priced above it.
        merged_price = applied.get("price_minor", tt.price_minor)
        merged_kind = applied.get("ticket_kind", tt.ticket_kind or "general")
        merged_qty = applied.get("quantity", tt.quantity)
        merged_min = applied.get("min_per_order", tt.min_per_order)
        merged_max = applied.get("max_per_order", tt.max_per_order)
        merged_scope = applied.get("access_scope", tt.access_scope or "all_dates")
        merged_dates = applied.get("selected_dates", list(tt.selected_dates or []))
        merged_slots = applied.get("selected_slot_ids", list(tt.selected_slot_ids or []))
        merged_options = (
            applied["group_options"] if "group_options" in applied else list(tt.group_options or [])
        )

        merged_price, merged_qty, normalized_options = _validate_ticket_creation_rules(
            event_id=tt.event_id,
            ticket_kind=merged_kind,
            price_minor=merged_price,
            quantity=merged_qty,
            min_per_order=merged_min,
            max_per_order=merged_max,
            access_scope=merged_scope,
            selected_dates=merged_dates,
            selected_slot_ids=merged_slots,
            group_options=merged_options,
            existing_group_options=list(tt.group_options or []),
        )
        if merged_kind == "group_pass" and ("group_options" in applied or "ticket_kind" in applied):
            applied["group_options"] = normalized_options
            applied["quantity"] = merged_qty
            applied["price_minor"] = merged_price

        _validate_presale(
            applied.get("presale_starts_at", tt.presale_starts_at),
            applied.get("sale_start", tt.sale_start),
        )
        if "gender_prices" in applied:
            _validate_gender_prices(applied["gender_prices"])
        merged_phases = (
            phases
            if phases is not None
            else [
                {
                    "name": p.name,
                    "price_minor": p.price_minor,
                    "ends_at": p.ends_at,
                    "quantity": p.quantity,
                }
                for p in tt.phases.all()
            ]
        )
        if merged_phases:
            _validate_phase_schedule(merged_phases, face_price_minor=merged_price)

        # ── THE BANDS ARE CHECKED AGAINST THE MERGED ROW TOO ──────────────
        #
        # Three things this rule depends on are independently editable and any
        # of them may be absent from this PATCH: the bands themselves, the
        # face price, and `max_per_order`. Validating the submitted bands
        # against the STORED price would let "cut the face price to 300" pass
        # while leaving a 400 band above it — the same error as submitting
        # that band directly, arrived at from the other side. `max_per_order`
        # matters for the identical reason: lowering it can strand a band
        # nobody can reach any more.
        merged_bands = (
            applied["group_bands"] if "group_bands" in applied else list(tt.group_bands or [])
        )
        merged_max = applied.get("max_per_order", tt.max_per_order)
        if merged_bands:
            _validate_group_bands(
                merged_bands, face_price_minor=merged_price, max_per_order=merged_max
            )

        # Read BEFORE the edit: the schedule is about to be replaced wholesale,
        # and the pricing history has to know what it replaced.
        had_phases = tt.phases.exists()

        with UnitOfWork() as uow:
            try:
                ok = self._ticket_types.update_if_version_matches(
                    ticket_type_id=ticket_type_id,
                    expected_version=expected_version,
                    changes=applied,
                )
            except IntegrityError as exc:
                # The no_oversell CHECK fired between the pre-check above and
                # this UPDATE: a concurrent reserve pushed committed tickets
                # above the new quantity.
                raise QuantityBelowCommittedError() from exc
            if not ok:
                raise StaleTicketTypeVersionError()
            if phases is not None:
                # AFTER the version-bump UPDATE on purpose: that UPDATE is the
                # statement that waits on any in-flight reserve's row lock, so
                # the schedule swap lands strictly between two locked reserves,
                # never interleaved with one.
                self._ticket_types.set_phases(ticket_type_id=ticket_type_id, phases=phases)
            self._record_edit_history(
                tt,
                applied=applied,
                had_phases=had_phases,
                has_phases=bool(phases) if phases is not None else had_phases,
            )

            uow.publish(
                TICKET_TYPE_UPDATED,
                {"ticket_type_id": str(ticket_type_id), "event_id": str(tt.event_id)},
                aggregate_id=str(ticket_type_id),
            )
            record_audit(
                actor_id=str(actor_id),
                action="ticket_type.updated",
                target_type="ticket_type",
                target_id=str(ticket_type_id),
            )
            transaction.on_commit(lambda: self._after_availability_change(tt.event_id))

        refreshed = self._ticket_types.get_active_by_id(ticket_type_id)
        if refreshed is None:  # pragma: no cover — just deleted mid-request
            raise TicketTypeNotFoundError(str(ticket_type_id))
        return refreshed

    # --- pricing history (written inside the edit's own transaction) -------

    def _record_creation_history(
        self, tt: TicketType, *, has_phases: bool, has_bands: bool
    ) -> None:
        """A new tier's first entries: its price, and any feature it was born
        with — dated at the tier's own `created_at`, so its first price period
        starts exactly when the tier did."""
        at = tt.created_at
        created = PricingChangeKind.CREATED.value
        self._history.record_price(
            ticket_type_id=tt.id, price_minor=tt.price_minor, kind=created, at=at
        )
        if has_phases:
            self._history.record_feature(
                ticket_type_id=tt.id,
                feature=PricingFeature.EARLY_BIRD.value,
                enabled=True,
                kind=created,
                at=at,
            )
        if has_bands:
            self._history.record_feature(
                ticket_type_id=tt.id,
                feature=PricingFeature.GROUP_OFFERS.value,
                enabled=True,
                kind=created,
                at=at,
            )

    def _record_edit_history(
        self, tt: TicketType, *, applied: dict, had_phases: bool, has_phases: bool
    ) -> None:
        """Append this edit to the tier's pricing history.

        Runs inside the edit's UnitOfWork, after the version-bump UPDATE has
        succeeded, so an entry and its change commit or roll back together — a
        409'd edit writes nothing.

        ── A TIER WITH NO HISTORY PREDATES THE LOG ──────────────────────────

        `tt` is the row as it was BEFORE this edit, so `tt.version == 1` means
        this is its first edit ever: the price and features on it have held
        since creation. That fact is written down now, dated at creation, before
        this edit's own entry — the analytics read would otherwise derive it,
        and this edit is about to make it underivable.

        A tier edited before the log existed has an unknown past. When this
        edit leaves a value alone, a BASELINE records "it was X from now"; when
        it changes the value, the EDITED entry already says that. Nothing is
        back-dated past what is known.
        """
        at = timezone.now()
        never_edited = tt.version == 1
        created = PricingChangeKind.CREATED.value
        baseline = PricingChangeKind.BASELINE.value
        edited = PricingChangeKind.EDITED.value

        new_price = int(applied.get("price_minor", tt.price_minor))
        price_changed = new_price != tt.price_minor
        if not self._history.has_price_history(tt.id):
            if never_edited:
                self._history.record_price(
                    ticket_type_id=tt.id, price_minor=tt.price_minor, kind=created, at=tt.created_at
                )
            elif not price_changed:
                self._history.record_price(
                    ticket_type_id=tt.id, price_minor=tt.price_minor, kind=baseline, at=at
                )
        if price_changed:
            self._history.record_price(
                ticket_type_id=tt.id, price_minor=new_price, kind=edited, at=at
            )

        had_bands = bool(tt.group_bands)
        has_bands = bool(applied["group_bands"]) if "group_bands" in applied else had_bands
        known = self._history.features_with_history(tt.id)
        for feature, was_on, now_on in (
            (PricingFeature.EARLY_BIRD.value, had_phases, has_phases),
            (PricingFeature.GROUP_OFFERS.value, had_bands, has_bands),
        ):
            if feature not in known and was_on:
                if never_edited:
                    self._history.record_feature(
                        ticket_type_id=tt.id,
                        feature=feature,
                        enabled=True,
                        kind=created,
                        at=tt.created_at,
                    )
                elif was_on == now_on:
                    self._history.record_feature(
                        ticket_type_id=tt.id, feature=feature, enabled=True, kind=baseline, at=at
                    )
            if was_on != now_on:
                self._history.record_feature(
                    ticket_type_id=tt.id, feature=feature, enabled=now_on, kind=edited, at=at
                )

    # --- reservation primitives (booking calls these) ----------------------

    def reserve(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        gender: str = "",
        presale_access: bool = False,
        group_option_id: str = "",
    ) -> ReservationOutcome:
        """Hold `quantity` tickets: quantity moves into `reserved`. Raises
        SaleNotStarted/SaleClosed/BelowMinPerOrder/ExceedsMaxPerOrder/SoldOut/TicketTypeNotFound.
        Atomic; decided under the tier's row lock.

        The outcome carries `unit_price_minor` (+ `phase_name`) — the price
        this locked decision actually settled on, a sale phase or face price.
        Callers that bill for the hold MUST use it rather than a price they
        read off the tier separately: that read wasn't serialised with anyone
        else's, so under contention it can quote a phase this reserve did not
        get.
        """
        if quantity < 1:
            raise InvalidReservationQuantityError()

        with UnitOfWork() as uow:
            outcome = self._reservation.reserve(
                ticket_type_id=ticket_type_id,
                quantity=quantity,
                gender=gender,
                presale_access=presale_access,
                group_option_id=group_option_id,
            )
            if outcome.became_sold_out:
                uow.publish(
                    TICKET_TYPE_SOLD_OUT,
                    {
                        "ticket_type_id": str(outcome.ticket_type_id),
                        "event_id": str(outcome.event_id),
                    },
                    aggregate_id=str(outcome.ticket_type_id),
                )
            transaction.on_commit(lambda: self._after_availability_change(outcome.event_id))

        return outcome

    def release(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        group_option_id: str = "",
    ) -> ReservationOutcome:
        """Free a hold: up to `quantity` moves out of `reserved` back to
        available. Safe to retry (clamped to what's reserved)."""
        if quantity < 1:
            raise InvalidReservationQuantityError()

        with UnitOfWork():
            outcome = self._reservation.release(
                ticket_type_id=ticket_type_id,
                quantity=quantity,
                group_option_id=group_option_id,
            )
            transaction.on_commit(lambda: self._after_availability_change(outcome.event_id))

        return outcome

    def return_sold(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
    ) -> ReservationOutcome:
        """Put refunded seats back on sale: up to `quantity` moves out of `sold`.

        Availability grows, so the event's display denormals and caches are
        refreshed after commit, which is also what lets the waiting-list sweep
        see that there is something to offer. Safe to retry (clamped to `sold`).
        """
        if quantity < 1:
            raise InvalidReservationQuantityError()

        with UnitOfWork():
            outcome = self._reservation.return_sold(
                ticket_type_id=ticket_type_id, quantity=quantity
            )
            transaction.on_commit(lambda: self._after_availability_change(outcome.event_id))

        return outcome

    def confirm_sold(
        self,
        *,
        ticket_type_id: uuid.UUID | str,
        quantity: int,
        group_option_id: str = "",
    ) -> ReservationOutcome:
        """Convert a hold to a sale: up to `quantity` moves from `reserved` to
        `sold`. Availability is unchanged, so only the display cache (which
        shows the sold count) is refreshed. Safe to retry."""
        if quantity < 1:
            raise InvalidReservationQuantityError()

        with UnitOfWork():
            outcome = self._reservation.confirm_sold(
                ticket_type_id=ticket_type_id,
                quantity=quantity,
                group_option_id=group_option_id,
            )
            # Availability didn't change → no event-denormal recompute needed,
            # just refresh the tier display (its sold count moved).
            transaction.on_commit(lambda: self._invalidate_tiers_display(outcome.event_id))

        return outcome
