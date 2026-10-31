from __future__ import annotations

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User

from .conftest import KYC

pytestmark = pytest.mark.django_db


def client_for(user) -> APIClient:
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def test_owner_completes_kyc_and_sees_the_wallet(org, owner):
    client = client_for(owner)
    r = client.post(f"/api/v1/organizations/{org.id}/wallet/kyc", KYC, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["status"] == "verified" and r.json()["account_last4"] == "9012"
    wallet = client.get(f"/api/v1/organizations/{org.id}/wallet").json()
    assert wallet["account"]["status"] == "verified"
    assert wallet["balances"]["withdrawable"] == 0
    assert wallet["settings"]["instant_fee_bps"] == 50


def test_quote_shows_fee_and_gst(org, owner):
    r = client_for(owner).post(
        f"/api/v1/organizations/{org.id}/wallet/payouts",
        {"amount_minor": 100_000, "kind": "instant", "preview": True},
        format="json",
    )
    assert r.json() == {
        "fee_minor": 500,
        "gst_minor": 90,
        "net_minor": 99_410,
        "amount_minor": 100_000,
        "kind": "instant",
    }


def test_strangers_and_anonymous_are_refused(org, stranger):
    assert APIClient().get(f"/api/v1/organizations/{org.id}/wallet").status_code == 401
    assert client_for(stranger).get(f"/api/v1/organizations/{org.id}/wallet").status_code == 403


def test_only_staff_change_payout_settings(owner):
    assert client_for(owner).get("/api/v1/admin/payout-settings").status_code == 403
    admin = User.objects.create_user(email="admin@example.com", password="x" * 14, is_staff=True)
    r = client_for(admin).put(
        "/api/v1/admin/payout-settings", {"instant_fee_bps": 75}, format="json"
    )
    assert r.status_code == 200 and r.json()["instant_fee_bps"] == 75
    assert client_for(admin).get("/api/v1/admin/wallet-payouts").status_code == 200
