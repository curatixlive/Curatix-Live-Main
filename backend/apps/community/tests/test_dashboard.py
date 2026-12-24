"""Phase 4: delegation, pinned events, analytics honesty, completeness."""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.repositories import UserRepository
from apps.community import post_services
from apps.community.dashboard_selectors import get_analytics, get_completeness
from apps.community.models import CommunityManager, OrganizerProfileDay
from apps.events.engagement import PLATFORM_TZ
from apps.events.models import Event, EventStatus
from apps.events.repositories import EventRepository
from apps.events.slugs import event_slug
from apps.organizations.models import Organization
from apps.organizations.repositories import OrganizationRepository
from core.models import AuditLog

pytestmark = pytest.mark.django_db
API = "/api/v1"
YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"


@pytest.fixture(autouse=True)
def _isolate(monkeypatch):
    from config.di import cache_port

    cache_port.cache_clear()
    monkeypatch.setattr(post_services._Cooldown, "hit", lambda *a, **k: None)
    yield
    cache_port.cache_clear()


def _user(email, **extra):
    u = UserRepository().create_user(email=email, password="s3cur3pass")
    u.full_name = extra.pop("full_name", "Test Person")
    for k, v in extra.items():
        setattr(u, k, v)
    u.save()
    return u


def _c(user=None):
    c = APIClient()
    if user is not None:
        c.force_authenticate(user)
    return c


@pytest.fixture
def owner():
    return _user("d-owner@example.com", full_name="Olive Owner")


@pytest.fixture
def org(owner):
    return OrganizationRepository().create(owner_id=owner.id, name="Dash Org")


@pytest.fixture
def helper():
    return _user("d-helper@example.com", full_name="Helen Helper")


@pytest.fixture
def stranger():
    return _user("d-stranger@example.com")


def _event(org, title="Future Show", days=5, status=EventStatus.LIVE):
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
    Event.objects.filter(pk=e.id).update(status=status)
    e.refresh_from_db()
    return e


def _grant(owner, org, email):
    return _c(owner).post(
        f"{API}/organizations/{org.id}/community/managers", {"email": email}, format="json"
    )


# ── delegation ───────────────────────────────────────────────────────────────
def test_owner_grants_a_manager_who_can_then_post_with_clear_attribution(owner, org, helper):
    r = _grant(owner, org, helper.email)
    assert r.status_code == 201, r.content
    post = _c(helper).post(
        f"{API}/organizations/{org.id}/posts/manage", {"body": "Doors at 7", "publish": True}
    )
    assert post.status_code == 201, post.content
    assert post.json()["author"] == "Helen"
    assert post.json()["author_role"] == "manager"
    # The public feed says the same thing — a post is never anonymous.
    feed = _c().get(f"{API}/organizations/{org.id}/posts").json()["data"]
    assert feed[0]["author"] == "Helen" and feed[0]["author_role"] == "manager"
    own = _c(owner).post(
        f"{API}/organizations/{org.id}/posts/manage", {"body": "Mine", "publish": True}
    )
    assert own.json()["author_role"] == "organiser"


def test_grant_and_revoke_are_audited_and_revoking_ends_access_at_once(owner, org, helper):
    grant = _grant(owner, org, helper.email).json()
    assert AuditLog.objects.filter(action="community.manager_granted").count() == 1
    me = _c(helper).get(f"{API}/organizations/{org.id}/posts/me").json()
    assert me["can_manage"] is True

    gone = _c(owner).delete(f"{API}/community/managers/{grant['id']}")
    assert gone.status_code == 204
    assert AuditLog.objects.filter(action="community.manager_revoked").count() == 1
    assert _c(helper).get(f"{API}/organizations/{org.id}/posts/me").json()["can_manage"] is False
    denied = _c(helper).post(
        f"{API}/organizations/{org.id}/posts/manage", {"body": "x", "publish": True}
    )
    assert denied.status_code == 403
    # The grant row is kept as the record; re-granting makes a new one.
    assert CommunityManager.objects.filter(revoked_at__isnull=False).count() == 1
    assert _grant(owner, org, helper.email).status_code == 201
    assert CommunityManager.objects.count() == 2


def test_a_manager_cannot_grant_revoke_or_list_managers(owner, org, helper, stranger):
    grant = _grant(owner, org, helper.email).json()
    base = f"{API}/organizations/{org.id}/community/managers"
    assert _c(helper).get(base).status_code == 403
    assert _c(helper).post(base, {"email": stranger.email}, format="json").status_code == 403
    assert _c(helper).delete(f"{API}/community/managers/{grant['id']}").status_code == 403
    assert _c(stranger).get(base).status_code == 403
    assert _c().get(base).status_code in (401, 403)


def test_grant_validation(owner, org, helper):
    base = f"{API}/organizations/{org.id}/community/managers"
    assert _c(owner).post(base, {"email": "nobody@example.com"}, format="json").status_code == 404
    assert _c(owner).post(base, {"email": owner.email}, format="json").status_code == 422
    assert _grant(owner, org, helper.email).status_code == 201
    assert _grant(owner, org, helper.email).status_code == 409
    assert _c(owner).post(base, {"email": "not-an-email"}, format="json").status_code == 400


def test_a_grant_is_scoped_to_one_organisation(owner, org, helper):
    other = OrganizationRepository().create(
        owner_id=_user("d-o2@example.com").id, name="Other Dash Org"
    )
    _grant(owner, org, helper.email)
    assert (
        _c(helper)
        .post(f"{API}/organizations/{other.id}/posts/manage", {"body": "x", "publish": True})
        .status_code
        == 403
    )
    assert _c(helper).get(f"{API}/organizations/{other.id}/community/analytics").status_code == 403


def test_a_manager_has_no_reach_into_money(owner, org, helper):
    """Delegation is for the page only: the payout, refund and settlement reads
    stay behind ownership and are not reachable by a community manager."""
    _grant(owner, org, helper.email)
    c = _c(helper)
    for path in ("/organizer/settlements", "/organizer/refunds", "/organizer/funnel"):
        body = c.get(f"{API}{path}")
        # Either refused outright, or scoped to the caller's OWN (empty) data.
        assert body.status_code in (200, 403, 404)
        if body.status_code == 200:
            data = body.json()
            rows = data.get("data", data.get("results", []))
            assert not rows


def test_managed_organizations_lists_only_active_grants(owner, org, helper):
    grant = _grant(owner, org, helper.email).json()
    rows = _c(helper).get(f"{API}/community/managed-organizations").json()["data"]
    assert [r["id"] for r in rows] == [str(org.id)]
    _c(owner).delete(f"{API}/community/managers/{grant['id']}")
    assert _c(helper).get(f"{API}/community/managed-organizations").json()["data"] == []


def test_managers_list_shows_who_granted_and_when(owner, org, helper):
    _grant(owner, org, helper.email)
    rows = _c(owner).get(f"{API}/organizations/{org.id}/community/managers").json()["data"]
    assert rows[0]["email"] == helper.email and rows[0]["granted_by"] == "Olive Owner"


# ── featured events ──────────────────────────────────────────────────────────
def test_pin_events_reorders_the_public_page_and_busts_the_cache(
    owner, org, django_capture_on_commit_callbacks
):
    a, b, c = _event(org, "Alpha", 3), _event(org, "Bravo", 4), _event(org, "Charlie", 5)
    page = lambda: _c().get(f"{API}/organizations/{org.id}/community").json()  # noqa: E731
    assert [e["title"] for e in page()["upcoming_events"]] == ["Alpha", "Bravo", "Charlie"]
    with django_capture_on_commit_callbacks(execute=True):
        r = _c(owner).put(
            f"{API}/organizations/{org.id}/community/featured-events",
            {"event_ids": [str(c.id), str(b.id)]},
            format="json",
        )
    assert r.status_code == 200, r.content
    after = page()
    assert [e["title"] for e in after["upcoming_events"]][:2] == ["Charlie", "Bravo"]
    assert after["featured_event_ids"] == [str(c.id), str(b.id)]
    assert AuditLog.objects.filter(action="community.featured_events_set").exists()
    listing = _c(owner).get(f"{API}/organizations/{org.id}/community/featured-events").json()
    assert [(e["title"], e["is_featured"]) for e in listing["data"]][:2] == [
        ("Charlie", True),
        ("Bravo", True),
    ]
    assert a.id  # silence unused


def test_pinning_rules(owner, org, helper, stranger):
    mine = [_event(org, f"E{i}", i + 2) for i in range(4)]
    draft = _event(org, "Draft", 9, status=EventStatus.DRAFT)
    foreign_org = OrganizationRepository().create(
        owner_id=_user("d-o3@example.com").id, name="Foreign"
    )
    foreign = _event(foreign_org, "Foreign Show")
    past = _event(org, "Old", -10)
    url = f"{API}/organizations/{org.id}/community/featured-events"
    put = lambda ids, who=owner: _c(who).put(  # noqa: E731
        url, {"event_ids": [str(i.id) for i in ids]}, format="json"
    )
    assert put(mine).status_code == 422  # more than three
    assert put([foreign]).status_code == 422  # not this organiser's
    assert put([draft]).status_code == 422  # not public
    assert put([past]).status_code == 422  # not upcoming
    assert put([mine[0]], stranger).status_code == 403
    assert put([mine[0], mine[0]]).json()["event_ids"] == [str(mine[0].id)]  # de-duplicated
    # A delegate may pin; revoking ends it.
    grant = _grant(owner, org, helper.email).json()
    assert put([mine[1]], helper).status_code == 200
    _c(owner).delete(f"{API}/community/managers/{grant['id']}")
    assert put([mine[2]], helper).status_code == 403
    assert put([]).status_code == 200  # clearing is allowed


def test_a_pinned_event_that_goes_private_vanishes_from_the_page(owner, org):
    e = _event(org, "Pulled")
    _c(owner).put(
        f"{API}/organizations/{org.id}/community/featured-events",
        {"event_ids": [str(e.id)]},
        format="json",
    )
    Event.objects.filter(pk=e.id).update(status=EventStatus.DRAFT)
    from config.di import cache_port

    cache_port().delete(f"community:{org.id}")
    page = _c().get(f"{API}/organizations/{org.id}/community").json()
    assert page["upcoming_events"] == [] and page["featured_event_ids"] == []


# ── analytics ────────────────────────────────────────────────────────────────
def _today():
    return timezone.now().astimezone(PLATFORM_TZ).date()


def test_no_recorded_days_means_unavailable_not_zero(owner, org):
    data = _c(owner).get(f"{API}/organizations/{org.id}/community/analytics").json()
    assert data["recorded_since"] is None
    assert data["estimated"]["profile_visits"] is None
    assert data["estimated"]["video_plays"] is None
    assert data["estimated"]["series"] == []
    assert "post_views" in data["unavailable"]
    # Exact counts are real zeros, because they are counted from rows that exist.
    assert data["exact"]["followers_total"] == 0


def test_series_starts_at_the_first_recorded_day_and_is_dense_after_it(owner, org):
    today = _today()
    first = today - timedelta(days=3)
    OrganizerProfileDay.objects.create(
        organization=org, date=first, profile_visits=4, video_plays=1
    )
    OrganizerProfileDay.objects.create(organization=org, date=today, profile_visits=2)
    d = get_analytics(org.id, days=30)
    s = d["estimated"]["series"]
    assert d["recorded_since"] == first.isoformat()
    assert d["covers_full_window"] is False
    assert [r["date"] for r in s][0] == first.isoformat()
    assert len(s) == 4  # first..today, quiet days are real zeros
    assert [r["profile_visits"] for r in s] == [4, 0, 0, 2]
    assert d["estimated"]["profile_visits"] == 6 and d["estimated"]["video_plays"] == 1
    assert d["window_start"] == (today - timedelta(days=29)).isoformat()


def test_an_unsupported_range_falls_back_and_ranges_are_enforced(owner, org):
    c = _c(owner)
    assert (
        c.get(f"{API}/organizations/{org.id}/community/analytics?days=7").json()["range_days"] == 7
    )
    for bad in ("0", "9999", "abc", "-5"):
        r = c.get(f"{API}/organizations/{org.id}/community/analytics?days={bad}")
        assert r.status_code == 200 and r.json()["range_days"] == 30


def test_analytics_is_private_and_manager_only(owner, org, stranger):
    r = _c(owner).get(f"{API}/organizations/{org.id}/community/analytics")
    assert "no-store" in r["Cache-Control"]
    assert _c(stranger).get(f"{API}/organizations/{org.id}/community/analytics").status_code == 403
    assert _c().get(f"{API}/organizations/{org.id}/community/analytics").status_code in (401, 403)


def test_analytics_query_budget_is_fixed(owner, org, django_assert_max_num_queries):
    for i in range(10):
        OrganizerProfileDay.objects.create(
            organization=org, date=_today() - timedelta(days=i), profile_visits=i
        )
    with django_assert_max_num_queries(14):
        assert (
            _c(owner).get(f"{API}/organizations/{org.id}/community/analytics?days=90").status_code
            == 200
        )


# ── completeness ─────────────────────────────────────────────────────────────
def test_completeness_is_computed_from_real_fields(owner, org):
    empty = get_completeness(Organization.objects.get(pk=org.id))
    assert empty["done"] == 0 and empty["percent"] == 0 and empty["total"] == 10
    Organization.objects.filter(pk=org.id).update(
        logo_url="https://x/l.png", tagline="Live nights", bio="Our story", city="Pune"
    )
    r = _c(owner).get(f"{API}/organizations/{org.id}/community/completeness").json()
    done = {i["id"] for i in r["items"] if i["done"]}
    assert done == {"logo", "tagline", "bio", "city"}
    assert r["percent"] == 40
    # Content items follow real rows, not toggles.
    _c(owner).post(f"{API}/organizations/{org.id}/posts/manage", {"body": "Hi", "publish": True})
    _c(owner).post(
        f"{API}/organizations/{org.id}/videos/manage",
        {"title": "Reel", "url": YT, "publish": True},
        format="json",
    )
    r = _c(owner).get(f"{API}/organizations/{org.id}/community/completeness").json()
    assert {"post", "video"} <= {i["id"] for i in r["items"] if i["done"]}


def test_a_draft_post_does_not_count_toward_completeness(owner, org):
    _c(owner).post(f"{API}/organizations/{org.id}/posts/manage", {"body": "Soon", "publish": False})
    r = _c(owner).get(f"{API}/organizations/{org.id}/community/completeness").json()
    assert "post" not in {i["id"] for i in r["items"] if i["done"]}
