"""Organiser GST profile and buyer tax invoices.

The checkout's GST arithmetic lives in `apps.booking` (it is part of the
price decided under the tier locks); this module only says what the rate is
and writes the invoice afterwards.
"""

from __future__ import annotations

import re

from django.db import transaction
from django.utils import timezone

from core.audit import record_audit

from .exceptions import InvalidGstDetails, NotOrganizationOwner, OrganizationNotFound
from .models import GstProfile, Invoice
from .repositories import GstProfileRepository, InvoiceRepository

GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
#: GST slabs that exist in India. A free-typed rate is how 180% gets charged.
ALLOWED_RATES_BPS = (0, 500, 1200, 1800, 2800)
_AUDITED = ("has_gst", "add_gst_on_top", "gst_rate_bps", "generate_invoices")


def gst_included_portion(gross_minor: int, rate_bps: int) -> int:
    """The tax inside a GST-INCLUSIVE amount: gross * r / (1 + r), half up."""
    if rate_bps <= 0:
        return 0
    return (gross_minor * rate_bps * 2 + (10_000 + rate_bps)) // ((10_000 + rate_bps) * 2)


def financial_year(now) -> str:
    year = now.year if now.month >= 4 else now.year - 1
    return f"{year % 100:02d}{(year + 1) % 100:02d}"


class BillingService:
    def __init__(
        self,
        profiles: GstProfileRepository,
        invoices: InvoiceRepository,
        organizations,
        notifier=None,
    ):
        self._profiles = profiles
        self._invoices = invoices
        self._orgs = organizations
        self._notifier = notifier

    def _owned_org(self, organization_id, actor_id):
        org = self._orgs.get_active_by_id(organization_id)
        if org is None:
            raise OrganizationNotFound("Organisation not found.")
        if str(org.owner_id) != str(actor_id):
            raise NotOrganizationOwner("Only the organisation's owner can change billing.")
        return org

    def get_profile(self, *, organization_id, actor_id) -> GstProfile | None:
        self._owned_org(organization_id, actor_id)
        return self._profiles.for_org(organization_id)

    def update_profile(self, *, organization_id, actor_id, data: dict) -> GstProfile:
        org = self._owned_org(organization_id, actor_id)
        has_gst = bool(data.get("has_gst"))
        if not has_gst:
            # Unticking GST switches every GST behaviour off, but keeps the
            # registered details so re-ticking does not mean retyping them.
            fields: dict[str, object] = {
                "has_gst": False,
                "generate_invoices": False,
                "add_gst_on_top": False,
            }
        else:
            gstin = str(data.get("gstin") or "").strip().upper()
            if not GSTIN_RE.match(gstin):
                raise InvalidGstDetails("Enter a valid 15-character GSTIN.")
            legal_name = str(data.get("legal_name") or "").strip()
            address = str(data.get("address") or "").strip()
            state = str(data.get("state") or "").strip()
            if not legal_name or not address or not state:
                raise InvalidGstDetails(
                    "Enter the legal name, address and state on your GST registration."
                )
            included = bool(data.get("gst_included", True))
            on_top = (not included) and bool(data.get("add_gst_on_top"))
            rate = int(data.get("gst_rate_bps") or 1800)
            if rate not in ALLOWED_RATES_BPS:
                raise InvalidGstDetails("Choose a GST rate of 0%, 5%, 12%, 18% or 28%.")
            fields = {
                "has_gst": True,
                "gstin": gstin,
                "legal_name": legal_name[:200],
                "address": address[:1000],
                "state": state[:60],
                "generate_invoices": bool(data.get("generate_invoices")),
                "gst_included": included,
                "add_gst_on_top": on_top,
                "gst_rate_bps": rate,
            }
        fields["updated_by_id"] = actor_id
        with transaction.atomic():
            row = self._profiles.upsert(org.id, **fields)
            record_audit(
                actor_id=str(actor_id),
                action="billing.gst_profile_updated",
                target_type="organization",
                target_id=str(org.id),
                metadata={
                    k: v
                    for k, v in fields.items()
                    if k in ("has_gst", "add_gst_on_top", "gst_rate_bps", "generate_invoices")
                },
            )
        return row

    def list_invoices(self, *, organization_id, actor_id) -> list[Invoice]:
        self._owned_org(organization_id, actor_id)
        return self._invoices.recent_for_org(organization_id)

    # ── issuing ────────────────────────────────────────────────────────────

    def issue_for_booking(self, booking) -> Invoice | None:
        """Issue (once) the buyer's invoice for a PAID booking, if the
        organiser asked for invoices. Idempotent on the booking."""
        existing = self._invoices.for_booking(booking.id)
        if existing is not None:
            return existing
        org_id = booking.event.organization_id
        with transaction.atomic():
            profile = self._invoices.lock_profile(org_id)
            if profile is None or not profile.has_gst or not profile.generate_invoices:
                return None
            existing = self._invoices.for_booking(booking.id)
            if existing is not None:
                return existing
            tickets_minor = (
                booking.total_amount_minor
                - booking.platform_fee_minor
                - booking.donation_amount_minor
            )
            gst_on_top = int(getattr(booking, "gst_amount_minor", 0) or 0)
            if gst_on_top:
                gst = gst_on_top
                taxable = tickets_minor - gst_on_top
            else:
                gst = gst_included_portion(tickets_minor, profile.gst_rate_bps)
                taxable = tickets_minor - gst
            prefix = f"{profile.gstin[-6:]}-{financial_year(timezone.localtime())}-"
            number = f"{prefix}{self._invoices.next_serial(prefix):06d}"
            invoice = self._invoices.create(
                booking=booking,
                organization_id=org_id,
                number=number,
                seller_gstin=profile.gstin,
                seller_legal_name=profile.legal_name,
                seller_address=profile.address,
                seller_state=profile.state,
                taxable_minor=taxable,
                gst_minor=gst,
                gst_rate_bps=profile.gst_rate_bps,
                platform_fee_minor=booking.platform_fee_minor,
                total_minor=booking.total_amount_minor - booking.donation_amount_minor,
            )
        if self._notifier is not None:
            transaction.on_commit(lambda: self._notifier(invoice, booking))
        return invoice
