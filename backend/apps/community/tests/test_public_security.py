"""The public profile surface: nothing private, nothing unpublished, right caching."""

import uuid
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.repositories import UserRepository
from apps.events.models import Event, EventStatus
from apps.events.repositories import EventRepository
from apps.events.slugs import event_slug
from apps.organizations.models import Organization
from apps.organizations.repositories import OrganizationRepository

pytestmark = pytest.mark.django_db
UA = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Safari/604.1"


@pytest.fixture(autouse=True)
def _isolate_cache():
    from config.di import cache_port

    cache_port.cache_clear()
    yield
    cache_port.cache_clear()


@pytest.fixture
def owner():
    return UserRepository().create_user(email="sec-owner@example.com", password="s3cur3pass")


@pytest.fixture
def org(owner):
    o = OrganizationRepository().create(owner_id=owner.id, name="Secure Org")
    Organization.objects.filter(pk=o.pk).update(payout_account_id="acc_TOPSECRET")
    return o


def _event(org, title, status, days=4):
    start = timezone.now() + timedelta(days=days)
    e = EventRepository().create(
        organization_id=org.id,
        title=title,
        venue="V",
        city="Pune",
        description="",
        starts_at=start,
        ends_at=start + timedelta(hours=2),
        slug=event_slug(title),
    )
    Event.objects.filter(pk=e.id).update(status=status)
    return e


def test_only_live_events_and_no_private_fields(org, owner):
    live = _event(org, "Live Show", EventStatus.LIVE)
    hidden = [
        _event(org, f"Hidden {s}", s)
        for s in (
            EventStatus.DRAFT,
            EventStatus.PENDING_REVIEW,
            EventStatus.REJECTED,
            EventStatus.PAUSED,
            EventStatus.ARCHIVED,
        )
    ]
    resp = APIClient().get(f"/api/v1/organizations/{org.id}/community")
    assert resp.status_code == 200
    blob = resp.content.decode()
    assert live.title in blob
    for e in hidden:
        assert e.title not in blob and str(e.id) not in blob
    for secret in ("acc_TOPSECRET", "sec-owner@example.com", str(owner.id), "payout_account"):
        assert secret not in blob
    assert set(resp.json()["organization"]) >= {"slug", "completed_events_count"}
    assert "public" in resp["Cache-Control"]


def test_beacon_response_is_empty_and_never_an_oracle(org):
    real = APIClient().post(
        f"/api/v1/organizations/{org.id}/engagement",
        {"beacon_id": str(uuid.uuid4())},
        format="json",
        HTTP_USER_AGENT=UA,
    )
    ghost = APIClient().post(
        f"/api/v1/organizations/{uuid.uuid4()}/engagement",
        {"beacon_id": str(uuid.uuid4())},
        format="json",
        HTTP_USER_AGENT=UA,
    )
    assert real.status_code == ghost.status_code == 204
    assert real.content == ghost.content == b""


def test_follow_endpoint_stays_private_and_anonymous_is_refused(org):
    anon = APIClient().get(f"/api/v1/organizations/{org.id}/follow")
    assert anon.status_code in (401, 403)
    fan = UserRepository().create_user(email="sec-fan@example.com", password="s3cur3pass")
    c = APIClient()
    c.force_authenticate(fan)
    r = c.get(f"/api/v1/organizations/{org.id}/follow")
    assert r.status_code == 200
    assert "no-store" in r["Cache-Control"] and "private" in r["Cache-Control"]


def test_community_query_budget_cold_then_warm(org, django_assert_max_num_queries):
    _event(org, "Budget Show", EventStatus.LIVE)
    client = APIClient()
    url = f"/api/v1/organizations/{org.id}/community"
    with django_assert_max_num_queries(14):  # cold: org+counts+events+reviews, bounded, no N+1
        assert client.get(url).status_code == 200
    with django_assert_max_num_queries(0):  # warm: served entirely from the cache
        assert client.get(url).status_code == 200


def test_sitemap_lists_only_organisers_with_a_public_event_and_leaks_nothing(org, owner):
    client = APIClient()
    empty = client.get("/api/v1/organizations/sitemap")
    assert empty.status_code == 200
    assert empty.json()["data"] == []

    _event(org, "Live one", EventStatus.LIVE)
    _event(org, "Draft", EventStatus.DRAFT)
    res = client.get("/api/v1/organizations/sitemap")
    rows = res.json()["data"]
    assert [r["id"] for r in rows] == [str(org.id)]
    assert set(rows[0]) == {"id", "slug", "updated_at"}
    assert "acc_TOPSECRET" not in res.content.decode()
    assert "public" in res["Cache-Control"]
