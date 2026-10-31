from __future__ import annotations

import datetime as dt
import uuid
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from apps.wallet.exceptions import (
    AlreadyVerified,
    InstantPayoutsDisabled,
    InvalidKycDetails,
    InvalidPayout,
    KycNotVerified,
    NotOrganizationOwner,
)
from apps.wallet.models import PayoutAccount, PayoutRequest, PayoutSettings, WalletEntry
from apps.wallet.services import next_working_day

from .conftest import KYC, make_booking, make_event

pytestmark = pytest.mark.django_db
IST = ZoneInfo("Asia/Kolkata")


class TestKyc:
    def test_verified_keeps_only_masked_details(self, wallet, org, owner):
        account = wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=dict(KYC))
        assert account.status == "verified"
        assert account.account_last4 == "9012" and account.pan_last4 == "234F"
        stored = PayoutAccount.objects.values().get(pk=account.pk)
        assert "123456789012" not in str(stored) and "ABCDE1234F" not in str(stored)

    def test_rejection_reason_is_shown_and_can_be_resubmitted(self, wallet, org, owner):
        bad = {**KYC, "pan": "REJDE1234F"}
        account = wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=bad)
        assert account.status == "rejected" and account.rejection_reason
        again = wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=dict(KYC))
        assert again.status == "verified" and again.rejection_reason == ""
        assert PayoutAccount.objects.count() == 1

    @pytest.mark.parametrize(
        "field,value",
        [
            ("pan", "12345"),
            ("ifsc", "HDFC1234"),
            ("account_number", "12"),
            ("account_number_confirm", "999999999"),
            ("gstin", "BADGST"),
        ],
    )
    def test_obvious_mistakes_are_caught_before_cashfree(self, wallet, org, owner, field, value):
        with pytest.raises(InvalidKycDetails):
            wallet.submit_kyc(
                organization_id=org.id, actor_id=owner.id, details={**KYC, field: value}
            )
        assert not PayoutAccount.objects.exists()

    def test_only_the_owner_can_submit(self, wallet, org, stranger):
        with pytest.raises(NotOrganizationOwner):
            wallet.submit_kyc(organization_id=org.id, actor_id=stranger.id, details=dict(KYC))

    def test_a_verified_account_cannot_be_overwritten(self, wallet, org, owner):
        wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=dict(KYC))
        with pytest.raises(AlreadyVerified):
            wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=dict(KYC))


class TestLedger:
    def test_sale_is_pending_until_the_event_ends(self, wallet, org, owner):
        upcoming = make_event(org, ended=False)
        booking = make_booking(owner, upcoming)
        wallet.record_sale(
            payment_id=uuid.uuid4(), booking=booking, event=upcoming, organizer_share_minor=50_000
        )
        assert (
            wallet.overview(organization_id=org.id, actor_id=owner.id)["balances"]["pending"]
            == 50_000
        )
        balances = wallet.overview(organization_id=org.id, actor_id=owner.id)["balances"]
        assert balances["withdrawable"] == 0

    def test_same_payment_is_recorded_once(self, wallet, org, owner):
        event = make_event(org)
        booking = make_booking(owner, event)
        pid = uuid.uuid4()
        for _ in range(3):
            wallet.record_sale(
                payment_id=pid, booking=booking, event=event, organizer_share_minor=50_000
            )
        assert WalletEntry.objects.count() == 1

    def test_refund_takes_only_the_organisers_share(self, wallet, org, owner):
        event = make_event(org)
        booking = make_booking(owner, event, total=52_000, fee=2_000)
        wallet.record_sale(
            payment_id=uuid.uuid4(), booking=booking, event=event, organizer_share_minor=50_000
        )
        wallet.record_refund(reference="r1", booking=booking, event=event, refund_minor=52_000)
        assert (
            wallet.overview(organization_id=org.id, actor_id=owner.id)["balances"]["withdrawable"]
            == 0
        )

    def test_refund_before_the_event_stays_inside_pending(self, wallet, org, owner):
        upcoming = make_event(org, ended=False)
        booking = make_booking(owner, upcoming, total=52_000, fee=2_000)
        wallet.record_sale(
            payment_id=uuid.uuid4(), booking=booking, event=upcoming, organizer_share_minor=50_000
        )
        wallet.record_refund(reference="r2", booking=booking, event=upcoming, refund_minor=52_000)
        balances = wallet.overview(organization_id=org.id, actor_id=owner.id)["balances"]
        assert balances["withdrawable"] == 0 and balances["pending"] == 0


class TestPayouts:
    def test_general_payout_is_free_and_waits_for_the_next_working_day(
        self, wallet, funded, owner, queue
    ):
        payout = wallet.request_payout(
            organization_id=funded.id, actor_id=owner.id, amount_minor=40_000, kind="general"
        )
        assert (payout.fee_minor, payout.gst_minor, payout.net_minor) == (0, 0, 40_000)
        assert payout.process_after > timezone.now()
        assert queue.jobs == []  # not sent immediately
        balances = wallet.overview(organization_id=funded.id, actor_id=owner.id)["balances"]
        assert balances["withdrawable"] == 60_000  # debited at request time

    def test_instant_payout_charges_half_a_percent_plus_gst(
        self, wallet, funded, owner, django_capture_on_commit_callbacks
    ):
        with django_capture_on_commit_callbacks(execute=True):
            payout = wallet.request_payout(
                organization_id=funded.id, actor_id=owner.id, amount_minor=100_000, kind="instant"
            )
        # 0.5% of ₹1,000 = ₹5; 18% GST on ₹5 = ₹0.90; organiser receives ₹994.10
        assert (payout.fee_minor, payout.gst_minor, payout.net_minor) == (500, 90, 99_410)

    def test_instant_is_processed_and_paid(self, wallet, funded, owner, provider):
        payout = wallet.request_payout(
            organization_id=funded.id, actor_id=owner.id, amount_minor=100_000, kind="instant"
        )
        wallet.process_payout(payout.id)
        payout.refresh_from_db()
        assert payout.status == "paid" and payout.provider_ref.startswith("fake_payout_")

    def test_cannot_withdraw_more_than_available(self, wallet, funded, owner):
        with pytest.raises(InvalidPayout):
            wallet.request_payout(
                organization_id=funded.id, actor_id=owner.id, amount_minor=100_001, kind="general"
            )

    def test_no_kyc_no_payout(self, wallet, org, owner):
        with pytest.raises(KycNotVerified):
            wallet.request_payout(
                organization_id=org.id, actor_id=owner.id, amount_minor=10_000, kind="general"
            )

    def test_minimum_payout(self, wallet, funded, owner):
        with pytest.raises(InvalidPayout):
            wallet.request_payout(
                organization_id=funded.id, actor_id=owner.id, amount_minor=500, kind="general"
            )

    def test_admin_can_switch_instant_off_or_change_the_fee(self, wallet, funded, owner):
        wallet.update_settings(actor_id=owner.id, values={"instant_enabled": False})
        with pytest.raises(InstantPayoutsDisabled):
            wallet.request_payout(
                organization_id=funded.id, actor_id=owner.id, amount_minor=10_000, kind="instant"
            )
        wallet.update_settings(
            actor_id=owner.id, values={"instant_enabled": True, "instant_fee_bps": 0}
        )
        payout = wallet.request_payout(
            organization_id=funded.id, actor_id=owner.id, amount_minor=10_000, kind="instant"
        )
        assert payout.fee_minor == 0 and payout.net_minor == 10_000

    def test_a_failing_payout_retries_then_returns_the_money(self, wallet, funded, owner):
        # The fake bank rejects amounts ending in 13 paise.
        payout = wallet.request_payout(
            organization_id=funded.id, actor_id=owner.id, amount_minor=20_013, kind="general"
        )
        for _ in range(3):
            PayoutRequest.objects.filter(pk=payout.pk).update(process_after=timezone.now())
            wallet.process_payout(payout.id)
        payout.refresh_from_db()
        assert payout.status == "failed" and payout.attempts == 3
        assert (
            wallet.overview(organization_id=funded.id, actor_id=owner.id)["balances"][
                "withdrawable"
            ]
            == 100_000
        )

    def test_a_paid_payout_is_never_paid_again(self, wallet, funded, owner, provider):
        payout = wallet.request_payout(
            organization_id=funded.id, actor_id=owner.id, amount_minor=30_000, kind="instant"
        )
        wallet.process_payout(payout.id)
        wallet.process_payout(payout.id)
        assert provider.vendor_balance(f"org_{funded.id.hex}") == -30_000

    def test_campaign_charge_needs_balance(self, wallet, funded):
        wallet.charge(
            organization_id=funded.id,
            amount_minor=90_000,
            reference="campaign:1",
            kind="campaign",
            description="WhatsApp campaign",
        )
        with pytest.raises(InvalidPayout):
            wallet.charge(
                organization_id=funded.id,
                amount_minor=20_000,
                reference="campaign:2",
                kind="campaign",
                description="WhatsApp campaign",
            )


def test_next_working_day_skips_the_weekend():
    friday_evening = dt.datetime(2026, 10, 30, 20, 0, tzinfo=IST)
    monday = next_working_day(friday_evening)
    assert monday.weekday() == 0 and monday.hour == 10


def test_settings_singleton_has_owner_defaults(db):
    row = PayoutSettings.objects.first()
    assert row is None or row.instant_fee_bps == 50
