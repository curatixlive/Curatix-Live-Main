"""N simultaneous payout requests can never withdraw more than the wallet holds."""

from __future__ import annotations

import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from django.db import connection

from apps.wallet.exceptions import InvalidPayout
from apps.wallet.models import PayoutRequest

from .conftest import KYC, make_booking, make_event


@pytest.mark.django_db(transaction=True)
def test_racing_requests_withdraw_exactly_once(wallet, org, owner):
    wallet.submit_kyc(organization_id=org.id, actor_id=owner.id, details=dict(KYC))
    event = make_event(org)
    booking = make_booking(owner, event)
    wallet.record_sale(
        payment_id=uuid.uuid4(), booking=booking, event=event, organizer_share_minor=50_000
    )

    def attempt(_):
        try:
            wallet.request_payout(
                organization_id=org.id, actor_id=owner.id, amount_minor=40_000, kind="general"
            )
            return "ok"
        except InvalidPayout:
            return "refused"
        finally:
            connection.close()

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(attempt, range(8)))

    assert results.count("ok") == 1
    assert PayoutRequest.objects.count() == 1
