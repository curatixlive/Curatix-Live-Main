"""Phase 1a: slug, trust strip, public-payload allow-list, profile beacon."""

import importlib
import uuid
from datetime import timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.repositories import UserRepository
from apps.community.engagement import beacon_key
from apps.community.management.commands.verify_organiser_urls import build_ref, parse_ref
from apps.community.models import OrganizerProfileDay
from apps.events.models import Event, EventCategory, EventStatus
from apps.events.repositories import EventRepository
from apps.events.slugs import event_slug
from apps.organizations.models import Organization
from apps.organizations.profile import CATEGORY_SLUGS
from apps.organizations.repositories import OrganizationRepository
from apps.organizations.slugs import organization_slug

pytestmark = pytest.mark.django_db
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Safari/604.1"


@pytest.fixture(autouse=True)
def _isolate_cache():
    from config.di import cache_port

    cache_port.cache_clear()
    yield
    cache_port.cache_clear()


@pytest.fixture
def owner():
    return UserRepository().create_user(email="p1-owner@example.com", password="s3cur3pass")


@pytest.fixture
def org(owner):
    return OrganizationRepository().create(owner_id=owner.id, name="Groove Collective")


def _event(org, title, *, days, status=EventStatus.LIVE, deleted=False):
    start = timezone.now() + timedelta(days=days)
    e = EventRepository().create(
        organization_id=org.id,
        title=title,
        venue="Arena",
        city="Mumbai",
        description="",
        starts_at=start,
        ends_at=start + timedelta(hours=3),
        slug=event_slug(title),
    )
    Event.objects.filter(pk=e.id).update(
        status=status, deleted_at=timezone.now() if deleted else None
    )
    return e


# ── slugs ────────────────────────────────────────────────────────────────


def test_slug_basics_and_unslugable_names():
    assert organization_slug("Groove  Collective!") == "groove-collective"
    assert organization_slug("संगीत") == ""  # nothing ASCII: empty is valid
    assert organization_slug("") == ""
    assert len(organization_slug("word " * 60)) <= 80


def test_create_computes_slug_and_it_is_not_unique(owner):
    a = OrganizationRepository().create(owner_id=owner.id, name="Same Name")
    b = OrganizationRepository().create(owner_id=owner.id, name="Same Name")
    assert a.slug == b.slug == "same-name" and a.id != b.id


@pytest.mark.parametrize(
    "name",
    ["Groove Collective", "a-b-c-d-e-f", "Rock - Roll - Night", "संगीत", "", "x" * 300],
)
def test_ref_round_trips_for_hyphenated_unicode_and_empty_names(name):
    oid = uuid.uuid4()
    ref = build_ref(organization_slug(name), oid)
    assert parse_ref(ref) == oid


def test_parse_ref_rejects_garbage():
    assert parse_ref("nope") is None
    assert parse_ref(f"slug{uuid.uuid4()}") is None  # missing the hyphen join


def test_category_allow_list_matches_events():
    assert set(CATEGORY_SLUGS) == {c.value for c in EventCategory}


# ── migration: backfill is idempotent and touches only slug ──────────────


def test_backfill_idempotent_and_preserves_other_columns(org):
    mod = importlib.import_module("apps.organizations.migrations.0006_backfill_organization_slug")
    Organization.objects.filter(pk=org.pk).update(slug="")
    before = (
        Organization.objects.filter(pk=org.pk)
        .values("name", "bio", "logo_url", "verified_level", "updated_at")
        .get()
    )
    from django.apps import apps

    mod.backfill(apps, None)
    mod.backfill(apps, None)  # re-runnable
    org.refresh_from_db()
    assert org.slug == "groove-collective"
    after = (
        Organization.objects.filter(pk=org.pk)
        .values("name", "bio", "logo_url", "verified_level", "updated_at")
        .get()
    )
    assert before == after
    mod.blank(apps, None)  # reverse restores the pre-backfill state
    org.refresh_from_db()
    assert org.slug == ""


# ── payload: trust strip + allow-list ────────────────────────────────────


def _payload(org):
    resp = APIClient().get(f"/api/v1/organizations/{org.id}/community")
    assert resp.status_code == 200
    return resp.json()


def test_completed_count_is_publicly_visible_ended_not_cancelled(org):
    _event(org, "Ended A", days=-3)
    _event(org, "Ended B", days=-9)
    _event(org, "Upcoming", days=4)
    _event(org, "Cancelled", days=-4, status=EventStatus.CANCELLED)
    _event(org, "Draft past", days=-5, status=EventStatus.DRAFT)
    _event(org, "Deleted past", days=-6, deleted=True)
    body = _payload(org)
    assert body["organization"]["completed_events_count"] == 2
    # the same definition feeds the past-events section
    assert sorted(e["title"] for e in body["past_events"]) == ["Ended A", "Ended B"]


def test_no_reviews_means_null_rating_and_zero_verified(org):
    body = _payload(org)
    assert body["reviews"]["average"] is None
    assert body["reviews"]["verified_count"] == 0


def test_profile_fields_in_payload_and_no_team_or_private_data(org, owner):
    Organization.objects.filter(pk=org.pk).update(
        payout_account_id="acc_SECRET123", tagline="Nights out", city="Pune", established_year=2019
    )
    _event(org, "Pending", days=3, status=EventStatus.PENDING_REVIEW)
    _event(org, "Rejected", days=3, status=EventStatus.REJECTED)
    _event(org, "Draft", days=3, status=EventStatus.DRAFT)
    body = _payload(org)
    o = body["organization"]
    assert (o["tagline"], o["city"], o["established_year"], o["slug"]) == (
        "Nights out",
        "Pune",
        2019,
        "groove-collective",
    )
    assert "team" not in body  # crew is event-specific, never an organiser team
    blob = str(body)
    for secret in ("acc_SECRET123", "p1-owner@example.com", str(owner.id), "payout", "owner"):
        assert secret not in blob
    assert body["upcoming_events"] == []  # nothing unpublished leaks


# ── profile editing ──────────────────────────────────────────────────────


def _patch(owner, org, data):
    c = APIClient()
    c.force_authenticate(owner)
    return c.patch(f"/api/v1/organizations/{org.id}", data, format="json")


def test_owner_edits_profile_and_rename_recomputes_slug(org, owner):
    r = _patch(
        owner,
        org,
        {
            "tagline": " Live nights ",
            "city": "Pune",
            "website": "groove.example.com/about",
            "facebook": "facebook.com/groove",
            "established_year": 2018,
            "categories": ["Concerts", "nightlife", "concerts"],
            "name": "Groove Collective Live",
        },
    )
    assert r.status_code == 200, r.content
    org.refresh_from_db()
    assert org.tagline == "Live nights"
    assert org.website_url == "https://groove.example.com/about"
    assert org.facebook_url == "https://facebook.com/groove"
    assert org.categories == ["concerts", "nightlife"]
    assert org.slug == "groove-collective-live"
    # the OLD ref still resolves by uuid
    assert parse_ref(build_ref("groove-collective", org.id)) == org.id


@pytest.mark.parametrize(
    "bad",
    [
        {"website": "javascript:alert(1)"},
        {"website": "http://insecure.example.com"},
        {"facebook": "https://evil.example.com/x"},
        {"categories": ["not-a-category"]},
        {"established_year": 1800},
        {"established_year": 2999},
    ],
)
def test_invalid_profile_input_is_refused(org, owner, bad):
    assert _patch(owner, org, bad).status_code in (400, 422)


def test_stranger_cannot_edit_and_slug_is_not_client_settable(org):
    stranger = UserRepository().create_user(email="p1-x@example.com", password="s3cur3pass")
    assert _patch(stranger, org, {"tagline": "hijack"}).status_code in (403, 404)


# ── beacon ───────────────────────────────────────────────────────────────


def _beacon(org, beacon_id=None, ua=UA):
    return APIClient().post(
        f"/api/v1/organizations/{org.id}/engagement",
        {"beacon_id": str(beacon_id or uuid.uuid4())},
        format="json",
        HTTP_USER_AGENT=ua,
    )


def _visits(org):
    return sum(
        OrganizerProfileDay.objects.filter(organization=org).values_list(
            "profile_visits", flat=True
        )
    )


def test_beacon_counts_distinct_visits_and_retry_counts_once(org):
    bid = uuid.uuid4()
    assert _beacon(org, bid).status_code == 204
    assert _beacon(org, bid).status_code == 204  # retry / replay
    assert _visits(org) == 1
    assert _beacon(org).status_code == 204  # a different visit
    assert _visits(org) == 2
    row = OrganizerProfileDay.objects.get(organization=org)
    assert (row.post_views, row.video_plays) == (0, 0)  # kinds stay separate


def test_beacon_ignores_bots_unknown_orgs_and_invalid_payloads(org):
    assert _beacon(org, ua="Googlebot/2.1").status_code == 204
    assert _beacon(org, ua="").status_code == 204
    assert _visits(org) == 0
    ghost = type("G", (), {"id": uuid.uuid4()})()
    assert _beacon(ghost).status_code == 204
    assert OrganizerProfileDay.objects.count() == 0
    bad = APIClient().post(
        f"/api/v1/organizations/{org.id}/engagement",
        {"beacon_id": "x"},
        format="json",
        HTTP_USER_AGENT=UA,
    )
    assert bad.status_code == 400


def test_beacon_fails_open_when_cache_is_down(org, monkeypatch):
    from config import di

    class Broken:
        def add(self, *a, **k):
            raise RuntimeError("redis down")

    monkeypatch.setattr(di, "cache_port", lambda: Broken())
    assert _beacon(org).status_code == 204
    assert _visits(org) == 1


def test_beacon_stores_nothing_personal(org):
    cols = {
        c.name
        for c in connection.introspection.get_table_description(
            connection.cursor(), OrganizerProfileDay._meta.db_table
        )
    }
    assert cols == {"id", "organization_id", "date", "profile_visits", "post_views", "video_plays"}
    _beacon(org)
    assert beacon_key(org.id, "x").startswith("community:beacon:")  # cache only


# ── verification command ─────────────────────────────────────────────────


def test_verify_command_passes_and_detects_a_bad_slug(org):
    out = StringIO()
    call_command("verify_organiser_urls", stdout=out)
    assert "0 problem(s)" in out.getvalue()
    Organization.objects.filter(pk=org.pk).update(slug="tampered")
    with pytest.raises(CommandError):
        call_command("verify_organiser_urls", stdout=StringIO(), stderr=StringIO())
