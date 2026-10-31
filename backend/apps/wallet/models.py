"""The organiser wallet: a KYC'd payout account, a ledger, and payout requests.

── CURATIX NEVER HOLDS THE MONEY ──────────────────────────────────────────

The organiser is a VENDOR at Cashfree (Easy Split). Cashfree runs the KYC,
holds the organiser's share of every sale, and pays it to their bank when asked.
These tables are Curatix's RECORD of that money — what was earned, refunded,
spent on campaigns and paid out — so the dashboard can show it and a payout
request can be validated under a lock before Cashfree is asked to move anything.

── THE LEDGER IS THE BALANCE ──────────────────────────────────────────────

There is no stored balance column. `WalletEntry` rows are append-only and signed;
the balance is their sum, split by `available_at`: a sale is PENDING until its
event ends and WITHDRAWABLE after. A stored balance would need updating on every
path that moves money, and the first missed path is money shown that is not there.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class PayoutAccountStatus(models.TextChoices):
    PENDING = "pending", "KYC under review"
    VERIFIED = "verified", "Verified"
    REJECTED = "rejected", "Rejected"


class PayoutAccount(models.Model):
    """One organisation's KYC'd vendor account at the payout provider.

    Only MASKED details are kept: the full account number and PAN go to the
    provider and nowhere else. The row is also the lock every payout request
    for this organisation takes, so two requests can never both withdraw.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.OneToOneField(
        "organizations.Organization", on_delete=models.PROTECT, related_name="payout_account"
    )
    vendor_id = models.CharField(max_length=50, unique=True)
    status = models.CharField(
        max_length=16, choices=PayoutAccountStatus.choices, default=PayoutAccountStatus.PENDING
    )
    rejection_reason = models.CharField(max_length=300, blank=True, default="")
    account_holder = models.CharField(max_length=120)
    account_last4 = models.CharField(max_length=4)
    ifsc = models.CharField(max_length=11)
    pan_last4 = models.CharField(max_length=4)
    business_type = models.CharField(max_length=40)
    gstin = models.CharField(max_length=15, blank=True, default="")
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    submitted_at = models.DateTimeField(auto_now_add=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "wallet_payout_account"
        indexes = [models.Index(fields=["status"], name="payout_account_status_idx")]

    def __str__(self) -> str:
        return f"{self.vendor_id} ({self.status})"


class WalletEntryKind(models.TextChoices):
    SALE = "sale", "Ticket sale"
    REFUND = "refund", "Refund"
    CAMPAIGN = "campaign", "WhatsApp campaign"
    PAYOUT = "payout", "Payout"
    PAYOUT_FEE = "payout_fee", "Instant payout fee"
    PAYOUT_REVERSAL = "payout_reversal", "Payout returned"
    ADJUSTMENT = "adjustment", "Adjustment"


class WalletEntry(models.Model):
    """One signed movement of an organiser's money. Never updated or deleted
    (except `split_assigned_at`, the provider bookkeeping marker)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.PROTECT, related_name="wallet_entries"
    )
    kind = models.CharField(max_length=20, choices=WalletEntryKind.choices)
    #: Signed paise: positive adds to the wallet, negative takes from it.
    amount_minor = models.BigIntegerField()
    #: When it counts as withdrawable. A sale: its event's end. Everything else: now.
    available_at = models.DateTimeField()
    description = models.CharField(max_length=200, blank=True, default="")
    event = models.ForeignKey(
        "events.Event", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    booking = models.ForeignKey(
        "booking.Booking", on_delete=models.PROTECT, null=True, blank=True, related_name="+"
    )
    payout = models.ForeignKey(
        "wallet.PayoutRequest",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="entries",
    )
    #: The idempotency key: one sale per payment, one refund per refund event…
    reference = models.CharField(max_length=120, unique=True)
    #: SALE only: when this share was credited to the vendor at the provider.
    split_assigned_at = models.DateTimeField(null=True, blank=True)
    split_error = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "wallet_entry"
        indexes = [
            models.Index(fields=["organization", "-created_at"], name="wallet_entry_org_recent"),
            models.Index(fields=["organization", "available_at"], name="wallet_entry_org_avail"),
            models.Index(
                fields=["created_at"],
                condition=models.Q(kind="sale", split_assigned_at__isnull=True),
                name="wallet_entry_split_pending",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind} {self.amount_minor} ({self.organization_id})"


class PayoutKind(models.TextChoices):
    GENERAL = "general", "General (next working day)"
    INSTANT = "instant", "Instant"


class PayoutStatus(models.TextChoices):
    SCHEDULED = "scheduled", "Scheduled"
    PROCESSING = "processing", "Processing"
    PAID = "paid", "Paid"
    FAILED = "failed", "Failed"


class PayoutRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.PROTECT, related_name="payout_requests"
    )
    kind = models.CharField(max_length=10, choices=PayoutKind.choices)
    #: What leaves the wallet.
    amount_minor = models.BigIntegerField()
    fee_minor = models.BigIntegerField(default=0)
    gst_minor = models.BigIntegerField(default=0)
    #: What reaches the bank: amount - fee - gst.
    net_minor = models.BigIntegerField()
    status = models.CharField(max_length=12, choices=PayoutStatus.choices)
    #: General payouts wait until this moment (next working day); instant: now.
    process_after = models.DateTimeField()
    provider_ref = models.CharField(max_length=120, blank=True, default="")
    error = models.CharField(max_length=300, blank=True, default="")
    attempts = models.PositiveIntegerField(default=0)
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "wallet_payout_request"
        indexes = [
            models.Index(fields=["organization", "-created_at"], name="payout_req_org_recent"),
            models.Index(
                fields=["process_after"],
                condition=models.Q(status="scheduled"),
                name="payout_req_due",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind} payout {self.amount_minor} ({self.status})"


class PayoutSettings(models.Model):
    """The admin's payout rules. A single row (`singleton()` in the repository)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    instant_enabled = models.BooleanField(default=True)
    #: Instant payout fee in basis points of the amount (50 = 0.5%).
    instant_fee_bps = models.PositiveIntegerField(default=50)
    #: GST charged on the fee, basis points (1800 = 18%).
    gst_bps = models.PositiveIntegerField(default=1800)
    #: Smallest payout an organiser may request, paise.
    min_payout_minor = models.PositiveIntegerField(default=10_000)
    #: What an organiser pays per WhatsApp campaign message, paise. `regular`
    #: is the list price; when `current` is lower the organiser sees the
    #: discount (~~₹1~~ ₹0.50, 50% off). Deducted from their wallet.
    whatsapp_regular_price_minor = models.PositiveIntegerField(default=100)
    whatsapp_price_minor = models.PositiveIntegerField(default=100)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, related_name="+"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "wallet_payout_settings"

    def __str__(self) -> str:
        return "Payout settings"
