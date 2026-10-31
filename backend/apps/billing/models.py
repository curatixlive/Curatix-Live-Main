"""An organiser's GST registration and the tax invoices issued in their name.

Curatix is not the seller of a ticket — the organiser is — so a customer's
GST invoice carries the ORGANISER's GSTIN, legal name and address, with the
Curatix buyer fee as its own separate line (owner's decision, 31 Oct 2026).
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class GstProfile(models.Model):
    """One per organisation. Absent = "no GST", the common case."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.CASCADE, related_name="gst_profile"
    )
    has_gst = models.BooleanField(default=False)
    gstin = models.CharField(max_length=15, blank=True, default="")
    legal_name = models.CharField(max_length=200, blank=True, default="")
    address = models.TextField(blank=True, default="")
    #: Indian state of registration (place of supply on the invoice).
    state = models.CharField(max_length=60, blank=True, default="")
    #: Email a GST invoice to every buyer after payment.
    generate_invoices = models.BooleanField(default=False)
    #: True = ticket prices already include GST (nothing is added at checkout).
    gst_included = models.BooleanField(default=True)
    #: Only meaningful when `gst_included` is False: add GST at checkout.
    add_gst_on_top = models.BooleanField(default=False)
    #: e.g. 1800 = 18%. Integer basis points, like every rate on the money path.
    gst_rate_bps = models.PositiveIntegerField(default=1800)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "billing_gst_profile"

    def __str__(self) -> str:
        return f"GST {self.gstin or '-'} for {self.organization_id}"

    @property
    def on_top_bps(self) -> int:
        """The rate charged ON TOP at checkout, or 0."""
        if self.has_gst and not self.gst_included and self.add_gst_on_top:
            return int(self.gst_rate_bps)
        return 0


class Invoice(models.Model):
    """A tax invoice issued to a buyer, in the organiser's name. Immutable:
    the seller details are COPIED, so editing the profile later cannot
    rewrite an invoice somebody already has."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    booking = models.OneToOneField(
        "booking.Booking", on_delete=models.PROTECT, related_name="gst_invoice"
    )
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.PROTECT, related_name="gst_invoices"
    )
    number = models.CharField(max_length=40, unique=True)
    seller_gstin = models.CharField(max_length=15)
    seller_legal_name = models.CharField(max_length=200)
    seller_address = models.TextField()
    seller_state = models.CharField(max_length=60, blank=True, default="")
    taxable_minor = models.BigIntegerField()
    gst_minor = models.BigIntegerField()
    gst_rate_bps = models.PositiveIntegerField()
    platform_fee_minor = models.BigIntegerField(default=0)
    total_minor = models.BigIntegerField()
    issued_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "billing_invoice"
        indexes = [
            models.Index(fields=["organization", "issued_at"], name="invoice_org_issued_idx")
        ]

    def __str__(self) -> str:
        return self.number
