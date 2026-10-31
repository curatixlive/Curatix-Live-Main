from __future__ import annotations

from django.db.models import Max

from core.base_repository import BaseRepository

from .models import GstProfile, Invoice


class GstProfileRepository(BaseRepository[GstProfile]):
    model = GstProfile

    def for_org(self, organization_id) -> GstProfile | None:
        return GstProfile.objects.filter(organization_id=organization_id).first()

    def upsert(self, organization_id, **fields) -> GstProfile:
        row, _ = GstProfile.objects.update_or_create(
            organization_id=organization_id, defaults=fields
        )
        return row

    def on_top_bps_for_event(self, event_id) -> int:
        """The GST rate added at checkout for this event's organiser, or 0.
        One indexed lookup; most organisers have no row at all."""
        row = (
            GstProfile.objects.filter(organization__events__id=event_id)
            .only("has_gst", "gst_included", "add_gst_on_top", "gst_rate_bps")
            .first()
        )
        return row.on_top_bps if row else 0

    def for_event(self, event_id) -> GstProfile | None:
        return GstProfile.objects.filter(organization__events__id=event_id).first()


class InvoiceRepository(BaseRepository[Invoice]):
    model = Invoice

    def for_booking(self, booking_id) -> Invoice | None:
        return Invoice.objects.filter(booking_id=booking_id).first()

    def next_serial(self, prefix: str) -> int:
        """Per-organiser, per-financial-year serial. Caller holds the profile
        row lock so two invoices cannot take the same number."""
        last = Invoice.objects.filter(number__startswith=prefix).aggregate(m=Max("number"))["m"]
        return int(last.rsplit("-", 1)[1]) + 1 if last else 1

    def create(self, **fields) -> Invoice:
        return Invoice.objects.create(**fields)

    def lock_profile(self, organization_id) -> GstProfile | None:
        return (
            GstProfile.objects.select_for_update().filter(organization_id=organization_id).first()
        )

    def recent_for_org(self, organization_id, limit: int = 50) -> list[Invoice]:
        return list(
            Invoice.objects.filter(organization_id=organization_id).order_by("-issued_at")[:limit]
        )
