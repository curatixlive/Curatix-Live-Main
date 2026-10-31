from __future__ import annotations

import datetime as dt
import uuid

import pytest
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.repositories import UserRepository
from apps.booking.models import Booking, BookingStatus
from apps.events.models import Event, EventStatus
from apps.organizations.models import Organization
from apps.organizations.repositories import OrganizationRepository
from apps.wallet.repositories import (
    PayoutAccountRepository,
    PayoutRequestRepository,
    PayoutSettingsRepository,
    WalletEntryRepository,
)
from apps.wallet.services import WalletService
from core.adapters.local.fake_vendor_payout import FakeVendorPayoutAdapter

KYC = {
    "account_holder": "Asha Rao",
    "account_number": "123456789012",
    "account_number_confirm": "123456789012",
    "ifsc": "HDFC0001234",
    "pan": "ABCDE1234F",
    "business_type": "Individual",
    "gstin": "",
    "phone": "9876543210",
}


class RecordingQueue:
    def __init__(self) -> None:
        self.jobs: list[tuple[str, dict]] = []

    def enqueue(self, name, payload, delay_seconds=0):
        self.jobs.append((name, payload))


@pytest.fixture
def owner(db) -> User:
    return User.objects.create_user(email="owner@example.com", password="x" * 14)


@pytest.fixture
def stranger(db) -> User:
    return User.objects.create_user(email="stranger@example.com", password="x" * 14)


@pytest.fixture
def org(owner) -> Organization:
    return Organization.objects.create(owner=owner, name="Groove Collective")


@pytest.fixture
def provider() -> FakeVendorPayoutAdapter:
    return FakeVendorPayoutAdapter()


@pytest.fixture
def queue() -> RecordingQueue:
    return RecordingQueue()


@pytest.fixture
def wallet(provider, queue) -> WalletService:
    return WalletService(
        accounts=PayoutAccountRepository(),
        entries=WalletEntryRepository(),
        payouts=PayoutRequestRepository(),
        settings_repo=PayoutSettingsRepository(),
        provider=provider,
        task_queue=queue,
        organizations=OrganizationRepository(),
        users=UserRepository(),
    )


def make_event(org, *, ended: bool = True) -> Event:
    now = timezone.now()
    starts = now - dt.timedelta(days=2) if ended else now + dt.timedelta(days=5)
    return Event.objects.create(
        organization=org,
        title="Sunburn Jazz",
        venue="Arena",
        city="Mumbai",
        starts_at=starts,
        ends_at=starts + dt.timedelta(hours=3),
        status=EventStatus.LIVE,
    )


def make_booking(user, event, *, total=52_000, fee=2_000) -> Booking:
    return Booking.objects.create(
        user=user,
        event=event,
        status=BookingStatus.PAID,
        hold_expires_at=timezone.now(),
        total_amount_minor=total,
        platform_fee_minor=fee,
        payment_order_id=f"order_{uuid.uuid4().hex[:10]}",
    )


@pytest.fixture
def funded(wallet, org, owner):
    """A verified organiser with ₹1,000 withdrawable (two ended-event sales)."""
    wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=dict(KYC))
    event = make_event(org)
    for _ in range(2):
        booking = make_booking(owner, event)
        wallet.record_sale(
            payment_id=uuid.uuid4(), booking=booking, event=event, organizer_share_minor=50_000
        )
    return org
