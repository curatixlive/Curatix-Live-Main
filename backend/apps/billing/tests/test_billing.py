from __future__ import annotations

import datetime as dt

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.billing.models import GstProfile, Invoice
from apps.billing.repositories import GstProfileRepository, InvoiceRepository
from apps.billing.services import BillingService, gst_included_portion
from apps.booking.models import Booking, BookingStatus
from apps.events.models import Event, EventStatus
from apps.organizations.models import Organization
from apps.organizations.repositories import OrganizationRepository

VALID = {
    "has_gst": True,
    "gstin": "29abcde1234f1z5",
    "legal_name": "Groove Collective LLP",
    "address": "1 MG Road, Bengaluru",
    "state": "Karnataka",
    "generate_invoices": True,
    "gst_included": False,
    "add_gst_on_top": True,
    "gst_rate_bps": 1800,
}


@pytest.fixture
def owner(db):
    return User.objects.create_user(email="owner@example.com", password="x" * 14)


@pytest.fixture
def org(owner):
    return Organization.objects.create(owner=owner, name="Groove")


def _client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _service(sent=None):
    return BillingService(
        profiles=GstProfileRepository(),
        invoices=InvoiceRepository(),
        organizations=OrganizationRepository(),
        notifier=(lambda inv, b: sent.append(inv.number)) if sent is not None else None,
    )


def _paid_booking(org, buyer, **money):
    start = timezone.now() + dt.timedelta(days=3)
    ev = Event.objects.create(
        organization=org,
        title="Jazz Night",
        venue="Hall",
        city="Bengaluru",
        starts_at=start,
        ends_at=start + dt.timedelta(hours=3),
        status=EventStatus.LIVE,
    )
    fields = {
        "total_amount_minor": 119_180,
        "platform_fee_minor": 1_180,
        "gst_amount_minor": 18_000,
    }
    fields.update(money)
    return Booking.objects.create(
        user=buyer, event=ev, status=BookingStatus.PAID, hold_expires_at=start, **fields
    )


def test_included_portion_is_exact():
    assert gst_included_portion(118_000, 1800) == 18_000
    assert gst_included_portion(0, 1800) == 0


@pytest.mark.django_db
class TestProfileApi:
    def test_empty_profile_reads_as_no_gst(self, owner, org):
        r = _client(owner).get(f"/api/v1/organizations/{org.id}/billing")
        assert r.status_code == 200 and r.json()["has_gst"] is False
        assert r["Cache-Control"] == "private, no-store"

    def test_owner_saves_and_gstin_is_normalised(self, owner, org):
        r = _client(owner).put(f"/api/v1/organizations/{org.id}/billing", VALID, format="json")
        assert r.status_code == 200
        assert r.json()["gstin"] == "29ABCDE1234F1Z5"
        assert GstProfile.objects.get(organization=org).on_top_bps == 1800

    def test_included_prices_never_add_on_top(self, owner, org):
        body = {**VALID, "gst_included": True, "add_gst_on_top": True}
        r = _client(owner).put(f"/api/v1/organizations/{org.id}/billing", body, format="json")
        assert r.json()["add_gst_on_top"] is False

    @pytest.mark.parametrize(
        "bad", [{"gstin": "123"}, {"legal_name": ""}, {"state": ""}, {"gst_rate_bps": 1700}]
    )
    def test_invalid_details_are_refused(self, owner, org, bad):
        r = _client(owner).put(
            f"/api/v1/organizations/{org.id}/billing", {**VALID, **bad}, format="json"
        )
        assert r.status_code == 422
        assert r.json()["error"]["code"] == "invalid_gst_details"

    def test_a_stranger_cannot_read_or_write(self, org):
        other = User.objects.create_user(email="x@example.com", password="x" * 14)
        assert _client(other).get(f"/api/v1/organizations/{org.id}/billing").status_code == 403

    def test_unticking_keeps_details_but_switches_everything_off(self, owner, org):
        c = _client(owner)
        c.put(f"/api/v1/organizations/{org.id}/billing", VALID, format="json")
        r = c.put(f"/api/v1/organizations/{org.id}/billing", {"has_gst": False}, format="json")
        assert r.json()["has_gst"] is False and r.json()["gstin"] == "29ABCDE1234F1Z5"
        assert GstProfile.objects.get(organization=org).on_top_bps == 0


@pytest.mark.django_db
class TestInvoices:
    def test_issued_once_in_the_organisers_name(
        self, owner, org, django_capture_on_commit_callbacks
    ):
        _client(owner).put(f"/api/v1/organizations/{org.id}/billing", VALID, format="json")
        booking = _paid_booking(org, owner)
        sent: list[str] = []
        with django_capture_on_commit_callbacks(execute=True):
            first = _service(sent).issue_for_booking(booking)
            again = _service(sent).issue_for_booking(booking)
        assert first is not None and again.id == first.id
        assert sent == [first.number]
        assert first.seller_gstin == "29ABCDE1234F1Z5"
        assert first.taxable_minor == 100_000 and first.gst_minor == 18_000
        assert first.platform_fee_minor == 1_180 and first.total_minor == 119_180
        assert first.number.endswith("-000001")

    def test_included_gst_is_extracted(self, owner, org):
        _client(owner).put(
            f"/api/v1/organizations/{org.id}/billing",
            {**VALID, "gst_included": True},
            format="json",
        )
        booking = _paid_booking(org, owner, total_amount_minor=119_180, gst_amount_minor=0)
        inv = _service().issue_for_booking(booking)
        assert inv.gst_minor == 18_000 and inv.taxable_minor == 100_000

    def test_no_invoice_when_not_asked_for(self, owner, org):
        _client(owner).put(
            f"/api/v1/organizations/{org.id}/billing",
            {**VALID, "generate_invoices": False},
            format="json",
        )
        assert _service().issue_for_booking(_paid_booking(org, owner)) is None
        assert Invoice.objects.count() == 0

    def test_serials_increase(self, owner, org):
        _client(owner).put(f"/api/v1/organizations/{org.id}/billing", VALID, format="json")
        a = _service().issue_for_booking(_paid_booking(org, owner))
        b = _service().issue_for_booking(_paid_booking(org, owner))
        assert a.number.endswith("-000001") and b.number.endswith("-000002")

    def test_pdf_and_email_render(self, owner, org):
        from apps.billing.invoice_pdf import build_invoice_pdf
        from apps.notifications.models import NotificationType
        from apps.notifications.templates import TemplateService

        _client(owner).put(f"/api/v1/organizations/{org.id}/billing", VALID, format="json")
        inv = _service().issue_for_booking(_paid_booking(org, owner))
        pdf = build_invoice_pdf(inv, buyer_name="Asha", buyer_email="a@x.com", event_title="Jazz")
        assert pdf.startswith(b"%PDF")
        import base64

        msg = TemplateService().render(
            notification_type=NotificationType.GST_INVOICE,
            channel="email",
            context={
                "name": "Asha",
                "organiser_name": inv.seller_legal_name,
                "gstin": inv.seller_gstin,
                "event_title": "Jazz",
                "invoice_number": inv.number,
                "amount_display": "₹1,191.80",
                "issued_at": "31 Oct 2026",
                "pdf_b64": base64.b64encode(pdf).decode(),
            },
        )
        assert inv.number in msg.body and msg.attachments
