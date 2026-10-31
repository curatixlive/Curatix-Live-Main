"""Wallet rules: KYC onboarding, the ledger, and payouts.

Lock discipline (the money-path rule): a payout request is decided under the
organisation's `PayoutAccount` row lock — balance read, request written, ledger
debited, commit. The provider is called OUTSIDE that lock, by the processing
task, which claims the request (status -> processing) under the request's own
row lock first. Every provider write carries an idempotency key, so a retry
after a crash can never pay twice.
"""

from __future__ import annotations

import logging
import re
import uuid
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.db import transaction
from django.utils import timezone

from core.audit import record_audit
from core.events import (
    WALLET_KYC_REJECTED,
    WALLET_KYC_VERIFIED,
    WALLET_PAYOUT_FAILED,
    WALLET_PAYOUT_PAID,
)
from core.ports.task_queue_port import TaskQueuePort
from core.ports.vendor_payout_port import VendorDetails, VendorPayoutPort
from core.unit_of_work import UnitOfWork

from .exceptions import (
    AlreadyVerified,
    InstantPayoutsDisabled,
    InvalidKycDetails,
    InvalidPayout,
    KycNotVerified,
    NotOrganizationOwner,
    OrganizationNotFound,
    PayoutAccountError,
)
from .models import (
    PayoutAccount,
    PayoutAccountStatus,
    PayoutKind,
    PayoutRequest,
    PayoutStatus,
    WalletEntryKind,
)
from .repositories import (
    PayoutAccountRepository,
    PayoutRequestRepository,
    PayoutSettingsRepository,
    WalletEntryRepository,
)

logger = logging.getLogger(__name__)

PROCESS_TASK = "wallet.process_payout"
MAX_PAYOUT_ATTEMPTS = 3
IST = ZoneInfo("Asia/Kolkata")
#: General payouts go out at this hour (IST) on the next working day.
GENERAL_PAYOUT_HOUR = 10

PAN_RE = re.compile(r"^[A-Z]{5}[0-9]{4}[A-Z]$")
IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")
GSTIN_RE = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
BUSINESS_TYPES = (
    "Individual",
    "Proprietorship",
    "Partnership",
    "Private Limited",
    "Public Limited",
    "LLP",
    "Trust",
    "Society",
    "NGO",
)


def _pct(amount: int, bps: int) -> int:
    return (amount * bps + 5_000) // 10_000


def next_working_day(now: datetime) -> datetime:
    """10:00 IST on the next Monday-Friday after `now` (bank holidays are the
    provider's problem: a transfer sent on one settles the following day)."""
    local = now.astimezone(IST)
    day = local.date() + timedelta(days=1)
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return datetime(day.year, day.month, day.day, GENERAL_PAYOUT_HOUR, tzinfo=IST)


def quote_fees(amount_minor: int, kind: str, settings_row) -> dict[str, int]:
    if kind == PayoutKind.INSTANT:
        fee = _pct(amount_minor, settings_row.instant_fee_bps)
        gst = _pct(fee, settings_row.gst_bps)
    else:
        fee = gst = 0
    return {"fee_minor": fee, "gst_minor": gst, "net_minor": amount_minor - fee - gst}


class WalletService:
    def __init__(
        self,
        *,
        accounts: PayoutAccountRepository,
        entries: WalletEntryRepository,
        payouts: PayoutRequestRepository,
        settings_repo: PayoutSettingsRepository,
        provider: VendorPayoutPort,
        task_queue: TaskQueuePort,
        organizations,
        users,
    ) -> None:
        self._accounts = accounts
        self._entries = entries
        self._payouts = payouts
        self._settings = settings_repo
        self._provider = provider
        self._tasks = task_queue
        self._orgs = organizations
        self._users = users

    # ── ownership ──────────────────────────────────────────────────────────

    def _owned_org(self, organization_id, actor_id):
        org = self._orgs.get_active_by_id(organization_id)
        if org is None:
            raise OrganizationNotFound("Organisation not found.")
        if str(org.owner_id) != str(actor_id):
            raise NotOrganizationOwner()
        return org

    # ── KYC ────────────────────────────────────────────────────────────────

    def submit_kyc(self, *, organization_id, actor_id, details: dict) -> PayoutAccount:
        """Register the organisation as a vendor at the provider, which runs KYC.

        Validated here first so an obvious typo is answered in the form rather
        than days later by a rejection. The full account number and PAN go to
        the provider only; Curatix keeps the last four digits.
        """
        org = self._owned_org(organization_id, actor_id)
        existing = self._accounts.get_for_org(org.id)
        if existing is not None and existing.status == PayoutAccountStatus.VERIFIED:
            raise AlreadyVerified()

        clean = self._clean_kyc(details)
        owner = self._users.get_by_id(actor_id)
        phone = re.sub(r"\D", "", clean["phone"] or (owner.phone if owner else ""))[-10:]
        if len(phone) != 10:
            raise InvalidKycDetails("Enter a 10-digit mobile number for the payout account.")
        vendor_id = existing.vendor_id if existing else f"org_{org.id.hex}"

        # External call BEFORE any transaction: KYC submission is not atomic
        # with our write, and a lock must never wait on the network.
        try:
            status = self._provider.create_vendor(
                VendorDetails(
                    vendor_id=vendor_id,
                    name=org.name,
                    email=(owner.email if owner else ""),
                    phone=phone,
                    account_holder=clean["account_holder"],
                    account_number=clean["account_number"],
                    ifsc=clean["ifsc"],
                    pan=clean["pan"],
                    business_type=clean["business_type"],
                    gstin=clean["gstin"],
                )
            )
        except Exception as exc:  # noqa: BLE001 — the provider's reason is shown
            raise PayoutAccountError(f"The payout provider refused the details: {exc}") from exc

        with UnitOfWork() as uow:
            account = existing or PayoutAccount(organization=org, vendor_id=vendor_id)
            account.account_holder = clean["account_holder"]
            account.account_last4 = clean["account_number"][-4:]
            account.ifsc = clean["ifsc"]
            account.pan_last4 = clean["pan"][-4:]
            account.business_type = clean["business_type"]
            account.gstin = clean["gstin"]
            account.submitted_by_id = actor_id
            self._apply_status(account, status.status, status.reason)
            self._accounts.save(account)
            self._publish_kyc(uow, account, org)
            record_audit(
                actor_id=str(actor_id),
                action="wallet.kyc_submitted",
                target_type="organization",
                target_id=str(org.id),
            )
        return account

    @staticmethod
    def _clean_kyc(details: dict) -> dict[str, str]:
        def text(key: str) -> str:
            return re.sub(r"\s+", " ", str(details.get(key) or "")).strip()

        clean = {
            "account_holder": text("account_holder"),
            "account_number": re.sub(r"\D", "", text("account_number")),
            "ifsc": text("ifsc").upper().replace(" ", ""),
            "pan": text("pan").upper().replace(" ", ""),
            "business_type": text("business_type"),
            "gstin": text("gstin").upper().replace(" ", ""),
            "phone": text("phone"),
        }
        if len(clean["account_holder"]) < 3:
            raise InvalidKycDetails("Enter the account holder's name as the bank has it.")
        if not 9 <= len(clean["account_number"]) <= 18:
            raise InvalidKycDetails("Enter a valid bank account number (9 to 18 digits).")
        if (
            text("account_number_confirm")
            and re.sub(r"\D", "", text("account_number_confirm")) != clean["account_number"]
        ):
            raise InvalidKycDetails("The two account numbers do not match.")
        if not IFSC_RE.match(clean["ifsc"]):
            raise InvalidKycDetails("Enter a valid IFSC code, like HDFC0001234.")
        if not PAN_RE.match(clean["pan"]):
            raise InvalidKycDetails("Enter a valid PAN, like ABCDE1234F.")
        if clean["business_type"] not in BUSINESS_TYPES:
            raise InvalidKycDetails("Choose a business type.")
        if clean["gstin"] and not GSTIN_RE.match(clean["gstin"]):
            raise InvalidKycDetails("Enter a valid 15-character GSTIN, or leave it empty.")
        return clean

    @staticmethod
    def _apply_status(account: PayoutAccount, status: str, reason: str) -> None:
        account.status = status
        account.rejection_reason = reason[:300] if status == PayoutAccountStatus.REJECTED else ""
        if status == PayoutAccountStatus.VERIFIED and account.verified_at is None:
            account.verified_at = timezone.now()

    def refresh_kyc(self, *, organization_id, actor_id=None) -> PayoutAccount | None:
        if actor_id is not None:
            self._owned_org(organization_id, actor_id)
        account = self._accounts.get_for_org(organization_id)
        if account is None or account.status == PayoutAccountStatus.VERIFIED:
            return account
        try:
            status = self._provider.vendor_status(account.vendor_id)
        except Exception:  # noqa: BLE001
            logger.exception("wallet.kyc_refresh_failed", extra={"vendor_id": account.vendor_id})
            return account
        if status.status != account.status:
            with UnitOfWork() as uow:
                self._apply_status(account, status.status, status.reason)
                self._accounts.save(account)
                self._publish_kyc(
                    uow, account, self._orgs.get_active_by_id(account.organization_id)
                )
        return account

    @staticmethod
    def _publish_kyc(uow, account: PayoutAccount, org) -> None:
        if account.status not in (PayoutAccountStatus.VERIFIED, PayoutAccountStatus.REJECTED):
            return
        payload = {
            "organization_id": str(account.organization_id),
            "owner_id": str(org.owner_id) if org else "",
            "organization_name": org.name if org else "",
        }
        if account.status == PayoutAccountStatus.VERIFIED:
            uow.publish(WALLET_KYC_VERIFIED, payload, aggregate_id=str(account.organization_id))
        else:
            uow.publish(
                WALLET_KYC_REJECTED,
                {**payload, "reason": account.rejection_reason},
                aggregate_id=str(account.organization_id),
            )

    def refresh_pending_kyc(self, limit: int = 100) -> int:
        changed = 0
        for account in self._accounts.list_pending(limit):
            before = account.status
            after = self.refresh_kyc(organization_id=account.organization_id)
            if after is not None and after.status != before:
                changed += 1
        return changed

    # ── the ledger ─────────────────────────────────────────────────────────

    def record_sale(self, *, payment_id, booking, event, organizer_share_minor: int) -> None:
        if organizer_share_minor <= 0:
            return
        self._entries.add(
            reference=f"sale:{payment_id}",
            organization_id=event.organization_id,
            kind=WalletEntryKind.SALE,
            amount_minor=organizer_share_minor,
            available_at=event.ends_at or event.starts_at,
            description=f"Tickets sold: {event.title}"[:200],
            event=event,
            booking=booking,
        )

    def record_refund(self, *, reference: str, booking, event, refund_minor: int) -> None:
        share = (
            booking.total_amount_minor - booking.platform_fee_minor - booking.donation_amount_minor
        )
        amount = min(max(refund_minor, 0), max(share, 0))
        if amount <= 0:
            return
        self._entries.add(
            reference=f"refund:{reference}",
            organization_id=event.organization_id,
            kind=WalletEntryKind.REFUND,
            amount_minor=-amount,
            # A refund nets against the sale it reverses: while that sale is
            # still pending, so is the refund, or withdrawable goes negative.
            available_at=max(timezone.now(), event.ends_at or event.starts_at),
            description=f"Refund: {event.title}"[:200],
            event=event,
            booking=booking,
        )

    def assign_pending_splits(self, *, limit: int = 100) -> int:
        """Credit each sale's share to the organiser's vendor balance.

        Run on a schedule rather than inside the payment webhook: Cashfree asks
        for two minutes between a captured payment and its split, and a sale
        whose organiser has not finished KYC simply waits for a later run.
        """
        done = 0
        entries = self._entries.sales_awaiting_split(
            older_than=timezone.now() - timedelta(minutes=3), limit=limit
        )
        vendors = self._accounts.vendor_ids_for_orgs({e.organization_id for e in entries})
        for entry in entries:
            vendor_id = vendors.get(entry.organization_id)
            booking = entry.booking
            if not vendor_id or booking is None or not booking.payment_order_id:
                continue
            try:
                self._provider.assign_split(
                    order_id=booking.payment_order_id,
                    vendor_id=vendor_id,
                    amount_minor=entry.amount_minor,
                    idempotency_key=f"split-{entry.id}",
                )
            except Exception as exc:  # noqa: BLE001 — recorded, retried next run
                self._entries.mark_split(entry.id, error=str(exc))
                continue
            self._entries.mark_split(entry.id)
            done += 1
        return done

    def charge(
        self, *, organization_id, amount_minor: int, reference: str, kind: str, description: str
    ):
        """Take money from the wallet for a platform service (a WhatsApp
        campaign). Decided under the same lock as a payout, so the two can
        never together spend more than is there."""
        if amount_minor <= 0:
            return None
        with UnitOfWork():
            account = self._accounts.lock_for_org(organization_id)
            if account is None or account.status != PayoutAccountStatus.VERIFIED:
                raise KycNotVerified()
            balance = self._entries.balances(organization_id)["withdrawable"]
            if balance < amount_minor:
                raise InvalidPayout(
                    f"Your wallet has ₹{balance / 100:,.2f} available; this needs "
                    f"₹{amount_minor / 100:,.2f}."
                )
            return self._entries.add(
                reference=reference,
                organization_id=organization_id,
                kind=kind,
                amount_minor=-amount_minor,
                available_at=timezone.now(),
                description=description[:200],
            )

    # ── payouts ────────────────────────────────────────────────────────────

    def quote(self, *, amount_minor: int, kind: str) -> dict:
        row = self._settings.singleton()
        return {**quote_fees(amount_minor, kind, row), "amount_minor": amount_minor, "kind": kind}

    def request_payout(
        self, *, organization_id, actor_id, amount_minor: int, kind: str
    ) -> PayoutRequest:
        self._owned_org(organization_id, actor_id)
        if kind not in PayoutKind.values:
            raise InvalidPayout("Choose a general or an instant payout.")
        row = self._settings.singleton()
        if kind == PayoutKind.INSTANT and not row.instant_enabled:
            raise InstantPayoutsDisabled()
        if amount_minor < row.min_payout_minor:
            raise InvalidPayout(f"The smallest payout is ₹{row.min_payout_minor / 100:,.0f}.")
        fees = quote_fees(amount_minor, kind, row)
        if fees["net_minor"] <= 0:
            raise InvalidPayout("That amount is smaller than the payout fee.")

        now = timezone.now()
        with UnitOfWork():
            account = self._accounts.lock_for_org(organization_id)
            if account is None or account.status != PayoutAccountStatus.VERIFIED:
                raise KycNotVerified()
            withdrawable = self._entries.balances(organization_id, now=now)["withdrawable"]
            if amount_minor > withdrawable:
                raise InvalidPayout(
                    f"You can withdraw up to ₹{max(withdrawable, 0) / 100:,.2f} right now."
                )
            payout = self._payouts.create(
                organization_id=organization_id,
                kind=kind,
                amount_minor=amount_minor,
                status=PayoutStatus.SCHEDULED,
                process_after=now if kind == PayoutKind.INSTANT else next_working_day(now),
                requested_by_id=actor_id,
                **fees,
            )
            self._entries.add(
                reference=f"payout:{payout.id}",
                organization_id=organization_id,
                kind=WalletEntryKind.PAYOUT,
                amount_minor=-amount_minor,
                available_at=now,
                description=f"{payout.get_kind_display()} payout",
                payout=payout,
            )
            record_audit(
                actor_id=str(actor_id),
                action="wallet.payout_requested",
                target_type="organization",
                target_id=str(organization_id),
                metadata={"payout_id": str(payout.id), "kind": kind, "amount_minor": amount_minor},
            )
            if kind == PayoutKind.INSTANT:
                payout_id = str(payout.id)
                transaction.on_commit(
                    lambda: self._tasks.enqueue(PROCESS_TASK, {"payout_id": payout_id})
                )
        return payout

    def process_due(self, *, limit: int = 100) -> int:
        ids = self._payouts.due_ids(now=timezone.now(), limit=limit)
        for payout_id in ids:
            self._tasks.enqueue(PROCESS_TASK, {"payout_id": str(payout_id)})
        return len(ids)

    def process_payout(self, payout_id) -> None:
        """Pay one request. Claim under its row lock, call the provider outside
        any lock, then record the outcome under the lock again."""
        with transaction.atomic():
            payout = self._payouts.lock(payout_id)
            if payout is None or payout.status != PayoutStatus.SCHEDULED:
                return
            if payout.process_after > timezone.now():
                return
            payout.status = PayoutStatus.PROCESSING
            payout.attempts += 1
            self._payouts.save(payout)
        account = self._accounts.get_for_org(payout.organization_id)

        try:
            if account is None:
                raise RuntimeError("No payout account for this organisation.")
            ref = self._provider.payout(
                vendor_id=account.vendor_id,
                amount_minor=payout.net_minor,
                idempotency_key=f"payout-{payout.id}",
            )
            charge = payout.fee_minor + payout.gst_minor
            if charge > 0:
                self._provider.collect_fee(
                    vendor_id=account.vendor_id,
                    amount_minor=charge,
                    idempotency_key=f"payout-fee-{payout.id}",
                )
        except Exception as exc:  # noqa: BLE001 — any provider error is retryable
            self._record_failure(payout.id, str(exc))
            return

        with UnitOfWork() as uow:
            locked = self._payouts.lock(payout.id)
            if locked is None or locked.status != PayoutStatus.PROCESSING:
                return
            locked.status = PayoutStatus.PAID
            locked.provider_ref = ref[:120]
            locked.error = ""
            locked.paid_at = timezone.now()
            self._payouts.save(locked)
            uow.publish(
                WALLET_PAYOUT_PAID,
                {
                    **self._payout_payload(locked),
                    "fee_minor": locked.fee_minor,
                    "gst_minor": locked.gst_minor,
                    "net_minor": locked.net_minor,
                    "provider_ref": locked.provider_ref,
                },
                aggregate_id=str(locked.id),
            )

    def _payout_payload(self, payout: PayoutRequest) -> dict:
        org = self._orgs.get_active_by_id(payout.organization_id)
        return {
            "organization_id": str(payout.organization_id),
            "owner_id": str(org.owner_id) if org else "",
            "payout_id": str(payout.id),
            "kind": payout.kind,
            "amount_minor": payout.amount_minor,
        }

    def _record_failure(self, payout_id, error: str) -> None:
        with UnitOfWork() as uow:
            payout = self._payouts.lock(payout_id)
            if payout is None:
                return
            payout.error = error[:300]
            if payout.attempts >= MAX_PAYOUT_ATTEMPTS:
                # Give the money back to the wallet: it never left Cashfree.
                payout.status = PayoutStatus.FAILED
                self._payouts.save(payout)
                self._entries.add(
                    reference=f"payout-reversal:{payout.id}",
                    organization_id=payout.organization_id,
                    kind=WalletEntryKind.PAYOUT_REVERSAL,
                    amount_minor=payout.amount_minor,
                    available_at=timezone.now(),
                    description="Payout failed — returned to your wallet",
                    payout=payout,
                )
                uow.publish(
                    WALLET_PAYOUT_FAILED,
                    {**self._payout_payload(payout), "reason": payout.error},
                    aggregate_id=str(payout.id),
                )
                logger.error("wallet.payout_failed", extra={"payout_id": str(payout.id)})
            else:
                payout.status = PayoutStatus.SCHEDULED
                payout.process_after = timezone.now() + timedelta(minutes=15 * payout.attempts)
                self._payouts.save(payout)

    # ── reads ──────────────────────────────────────────────────────────────

    def overview(self, *, organization_id, actor_id) -> dict:
        org = self._owned_org(organization_id, actor_id)
        row = self._settings.singleton()
        return {
            "organization_id": str(org.id),
            "account": self._accounts.get_for_org(org.id),
            "balances": self._entries.balances(org.id),
            "entries": self._entries.recent(org.id),
            "payouts": self._payouts.for_org(org.id),
            "settings": row,
        }

    # ── admin ──────────────────────────────────────────────────────────────

    def whatsapp_price(self) -> dict:
        """The per-message WhatsApp campaign price, and the discount to show."""
        row = self._settings.singleton()
        regular, current = row.whatsapp_regular_price_minor, row.whatsapp_price_minor
        off = round((regular - current) * 100 / regular) if regular and current < regular else 0
        return {"regular_minor": regular, "current_minor": current, "discount_pct": off}

    def refund_charge(
        self, *, organization_id, amount_minor: int, reference: str, description: str
    ):
        """Give back part of a charge that was not used (messages that failed)."""
        if amount_minor <= 0:
            return None
        return self._entries.add(
            reference=reference,
            organization_id=organization_id,
            kind=WalletEntryKind.ADJUSTMENT,
            amount_minor=amount_minor,
            available_at=timezone.now(),
            description=description[:200],
        )

    def update_settings(self, *, actor_id, values: dict):
        row = self._settings.singleton()
        for key in (
            "instant_enabled",
            "instant_fee_bps",
            "gst_bps",
            "min_payout_minor",
            "whatsapp_regular_price_minor",
            "whatsapp_price_minor",
        ):
            if key in values:
                setattr(row, key, values[key])
        if row.instant_fee_bps > 1_000:
            raise InvalidPayout("The instant fee cannot be more than 10%.")
        if row.gst_bps > 2_800:
            raise InvalidPayout("GST cannot be more than 28%.")
        row.updated_by_id = actor_id
        self._settings.save(row)
        record_audit(
            actor_id=str(actor_id), action="wallet.settings_updated", metadata=dict(values)
        )
        return row


def new_reference() -> str:
    return uuid.uuid4().hex
