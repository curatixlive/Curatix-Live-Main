"""Phase 2: organiser posts, engagement, reports, moderation, notifications."""

from __future__ import annotations

import io
import threading
import uuid
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.repositories import UserRepository
from apps.community import post_services
from apps.community.models import (
    CommentReport,
    CommentStatus,
    CommunityPost,
    PostComment,
    PostLike,
    PostMedia,
    PostReport,
    PostStatus,
)
from apps.organizations.models import Organization, OrganizationFollow
from apps.organizations.repositories import OrganizationRepository

pytestmark = pytest.mark.django_db
API = "/api/v1"


@pytest.fixture(autouse=True)
def _isolate(monkeypatch, request):
    from config.di import cache_port

    cache_port.cache_clear()
    # Cooldowns are exercised on purpose in ONE test; everywhere else they would
    # only make the suite order-dependent.
    if "real_cooldown" not in request.fixturenames:
        monkeypatch.setattr(post_services._Cooldown, "hit", lambda *a, **k: None)
    yield
    cache_port.cache_clear()


@pytest.fixture
def real_cooldown():
    """Marker: this test exercises the real cooldown."""


class FakeStorage:
    def __init__(self):
        self.objects = {}

    def upload(self, *, path, content, content_type):
        self.objects[path] = content
        return f"https://cdn.test/{path}"

    def delete(self, *, path):
        self.objects.pop(path, None)


@pytest.fixture
def storage(monkeypatch):
    fake = FakeStorage()
    monkeypatch.setattr("config.di.storage_port", lambda: fake)
    return fake


def _user(email, **extra):
    u = UserRepository().create_user(email=email, password="s3cur3pass")
    for k, v in extra.items():
        setattr(u, k, v)
    if extra:
        u.save()
    return u


def _client(user=None):
    c = APIClient()
    if user is not None:
        c.force_authenticate(user)
    return c


@pytest.fixture
def owner():
    return _user("poster-owner@example.com")


@pytest.fixture
def org(owner):
    return OrganizationRepository().create(owner_id=owner.id, name="Posting Org")


@pytest.fixture
def fan(org):
    u = _user("fan@example.com")
    OrganizationFollow.objects.create(user=u, organization=org)
    return u


@pytest.fixture
def stranger():
    return _user("stranger@example.com")


@pytest.fixture
def staff():
    return _user("mod@example.com", is_staff=True)


def _png(name="p.png", size=(64, 64)):
    buf = io.BytesIO()
    Image.new("RGB", size, (200, 30, 30)).save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


def _publish(client, org, body="Doors open at seven."):
    r = client.post(
        f"{API}/organizations/{org.id}/posts/manage", {"body": body, "publish": True}, format="json"
    )
    assert r.status_code == 201, r.content
    return r.json()


# ── publishing ────────────────────────────────────────────────────────────────
def test_owner_creates_draft_then_publishes_and_it_appears_in_the_feed(org, owner):
    c = _client(owner)
    draft = c.post(f"{API}/organizations/{org.id}/posts/manage", {"body": "Draft"}, format="json")
    assert draft.status_code == 201 and draft.json()["status"] == "draft"
    feed = _client().get(f"{API}/organizations/{org.id}/posts").json()
    assert feed["data"] == []
    pub = c.post(f"{API}/community/posts/{draft.json()['id']}/publish")
    assert pub.status_code == 200 and pub.json()["status"] == "published"
    feed = _client().get(f"{API}/organizations/{org.id}/posts").json()
    assert [p["body"] for p in feed["data"]] == ["Draft"]


def test_only_the_organiser_can_publish_and_it_is_enforced_server_side(org, fan, stranger):
    for who in (fan, stranger, None):
        r = _client(who).post(
            f"{API}/organizations/{org.id}/posts/manage",
            {"body": "x", "publish": True},
            format="json",
        )
        assert r.status_code in (401, 403)
    assert CommunityPost.objects.count() == 0


@pytest.mark.parametrize(
    "body",
    ["", "   ", "x" * 2001, "a http://a.io b http://b.io c http://c.io d http://d.io"],
)
def test_invalid_bodies_are_refused(org, owner, body):
    r = _client(owner).post(
        f"{API}/organizations/{org.id}/posts/manage", {"body": body}, format="json"
    )
    assert r.status_code in (400, 422)
    assert CommunityPost.objects.count() == 0


def test_duplicate_content_is_refused_within_a_day(org, owner):
    c = _client(owner)
    _publish(c, org, "Same words")
    r = c.post(
        f"{API}/organizations/{org.id}/posts/manage",
        {"body": "  same   WORDS ", "publish": True},
        format="json",
    )
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_post"


def test_publish_cooldown_returns_429_with_wait(org, owner, monkeypatch, real_cooldown):
    monkeypatch.setattr(post_services, "POST_COOLDOWN_SECONDS", 60)
    c = _client(owner)
    _publish(c, org, "First")
    r = c.post(
        f"{API}/organizations/{org.id}/posts/manage",
        {"body": "Second", "publish": True},
        format="json",
    )
    assert r.status_code == 429
    assert r.json()["error"]["details"]["retry_after_seconds"] == 60


def test_cooldown_fails_open_when_the_cache_is_down(org, owner, monkeypatch, real_cooldown):
    class Down:
        def add(self, *a, **k):
            raise RuntimeError("redis down")

    svc = post_services.PostService(
        posts=post_services.CommunityPostRepository(),
        organizations=OrganizationRepository(),
        cache=Down(),
        storage=FakeStorage(),
    )
    post = svc.create_post(organization_id=org.id, actor=owner, body="Still works", publish=True)
    assert post.status == PostStatus.PUBLISHED


def test_edit_pin_archive_delete(org, owner):
    c = _client(owner)
    p = _publish(c, org, "Original")
    e = c.patch(f"{API}/community/posts/{p['id']}/manage", {"body": "Edited"}, format="json")
    assert e.status_code == 200 and e.json()["body"] == "Edited"
    assert c.post(f"{API}/community/posts/{p['id']}/pin").json()["is_pinned"] is True
    feed = _client().get(f"{API}/organizations/{org.id}/posts").json()
    assert [x["id"] for x in feed["pinned"]] == [p["id"]] and feed["data"] == []
    assert c.post(f"{API}/community/posts/{p['id']}/archive").json()["status"] == "archived"
    assert _client().get(f"{API}/organizations/{org.id}/posts").json()["data"] == []
    assert c.delete(f"{API}/community/posts/{p['id']}/manage").status_code == 204
    assert CommunityPost.objects.get(pk=p["id"]).deleted_at is not None  # soft
    assert _client().get(f"{API}/community/posts/{p['id']}").status_code == 404


def test_at_most_three_pinned(org, owner):
    c = _client(owner)
    ids = [_publish(c, org, f"Post {i}")["id"] for i in range(4)]
    for i in ids[:3]:
        assert c.post(f"{API}/community/posts/{i}/pin").status_code == 200
    assert c.post(f"{API}/community/posts/{ids[3]}/pin").status_code == 409


def test_someone_elses_post_looks_like_it_does_not_exist(org, owner, stranger):
    p = _publish(_client(owner), org)
    s = _client(stranger)
    assert (
        s.patch(
            f"{API}/community/posts/{p['id']}/manage", {"body": "hax"}, format="json"
        ).status_code
        == 404
    )
    assert s.delete(f"{API}/community/posts/{p['id']}/manage").status_code == 404
    assert s.post(f"{API}/community/posts/{p['id']}/archive").status_code == 404


# ── media ─────────────────────────────────────────────────────────────────────
def test_media_needs_alt_text_a_real_image_and_ownership(org, owner, stranger, storage):
    c = _client(owner)
    p = _publish(c, org)
    url = f"{API}/community/posts/{p['id']}/media"
    assert c.post(url, {"image": _png()}, format="multipart").status_code == 400  # no alt
    bad = SimpleUploadedFile("x.png", b"not an image at all", content_type="image/png")
    assert c.post(url, {"image": bad, "alt_text": "x"}, format="multipart").status_code in (
        400,
        422,
    )
    ok = c.post(url, {"image": _png(), "alt_text": "The stage at night"}, format="multipart")
    assert ok.status_code == 201 and ok.json()["alt_text"] == "The stage at night"
    assert len(storage.objects) == 1
    assert (
        _client(stranger)
        .post(url, {"image": _png(), "alt_text": "mine now"}, format="multipart")
        .status_code
        == 404
    )
    feed = _client().get(f"{API}/organizations/{org.id}/posts").json()["data"][0]
    assert feed["media"][0]["alt_text"] == "The stage at night"
    assert c.delete(f"{API}/community/media/{ok.json()['id']}").status_code == 204
    assert PostMedia.objects.count() == 0


def test_a_post_carries_at_most_six_photographs(org, owner, storage):
    c = _client(owner)
    p = _publish(c, org)
    url = f"{API}/community/posts/{p['id']}/media"
    for i in range(6):
        assert (
            c.post(url, {"image": _png(), "alt_text": f"p{i}"}, format="multipart").status_code
            == 201
        )
    assert c.post(url, {"image": _png(), "alt_text": "7"}, format="multipart").status_code == 422


# ── public security ───────────────────────────────────────────────────────────
def test_drafts_hidden_archived_and_deleted_never_reach_the_public(org, owner):
    c = _client(owner)
    live = _publish(c, org, "Live post")
    hidden = _publish(c, org, "Hidden post")
    CommunityPost.objects.filter(pk=hidden["id"]).update(status=PostStatus.HIDDEN)
    c.post(f"{API}/organizations/{org.id}/posts/manage", {"body": "Just a draft"}, format="json")
    feed = _client().get(f"{API}/organizations/{org.id}/posts")
    bodies = [p["body"] for p in feed.json()["data"]]
    assert bodies == ["Live post"]
    text = feed.content.decode()
    for secret in ("poster-owner@example.com", "owner_id", "payout"):
        assert secret not in text
    assert _client().get(f"{API}/community/posts/{hidden['id']}").status_code == 404
    assert "public" in feed["Cache-Control"]
    assert live["id"]


def test_feed_is_cursor_paginated_newest_first_without_duplicates(org, owner):
    c = _client(owner)
    for i in range(14):
        _publish(c, org, f"Post number {i}")
    first = _client().get(f"{API}/organizations/{org.id}/posts").json()
    assert len(first["data"]) == 10 and first["meta"]["next"]
    second = _client().get(first["meta"]["next"]).json()
    ids = [p["id"] for p in first["data"] + second["data"]]
    assert len(ids) == len(set(ids)) == 14
    assert first["data"][0]["body"] == "Post number 13"


def test_feed_query_budget_does_not_grow_with_the_page(
    org, owner, fan, django_assert_max_num_queries
):
    c = _client(owner)
    ids = [_publish(c, org, f"Budget {i}")["id"] for i in range(8)]
    for i in ids:
        PostComment.objects.create(post_id=i, user=fan, body="nice")
        PostLike.objects.create(post_id=i, user=fan)
    with django_assert_max_num_queries(7):
        r = _client().get(f"{API}/organizations/{org.id}/posts")
    assert r.status_code == 200
    card = r.json()["data"][0]
    assert (
        card["like_count"] == 1 and card["comment_count"] == 1 and len(card["comment_preview"]) == 1
    )


# ── likes ─────────────────────────────────────────────────────────────────────
def test_like_is_idempotent_and_unlike_works(org, owner, fan):
    p = _publish(_client(owner), org)
    c = _client(fan)
    assert c.put(f"{API}/community/posts/{p['id']}/like").json() == {"liked": True, "like_count": 1}
    assert c.put(f"{API}/community/posts/{p['id']}/like").json()["like_count"] == 1
    me = c.get(f"{API}/organizations/{org.id}/posts/me?ids={p['id']}").json()
    assert me["liked_post_ids"] == [p["id"]] and me["can_manage"] is False
    assert c.delete(f"{API}/community/posts/{p['id']}/like").json() == {
        "liked": False,
        "like_count": 0,
    }
    assert _client().put(f"{API}/community/posts/{p['id']}/like").status_code in (401, 403)


@pytest.mark.django_db(transaction=True)
def test_concurrent_likes_by_one_user_are_one_row(org, owner, fan):
    p = _publish(_client(owner), org)
    errors = []

    def press():
        try:
            _client(fan).put(f"{API}/community/posts/{p['id']}/like")
        except Exception as e:  # pragma: no cover
            errors.append(e)
        finally:
            connection.close()

    threads = [threading.Thread(target=press) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert not errors
    assert PostLike.objects.filter(post_id=p["id"]).count() == 1


# ── comments ──────────────────────────────────────────────────────────────────
def test_comment_rules(org, owner, fan, stranger):
    p = _publish(_client(owner), org)
    url = f"{API}/community/posts/{p['id']}/comments"
    # strangers (not followers) cannot comment; anonymous cannot either
    assert _client(stranger).post(url, {"body": "hi"}, format="json").status_code == 403
    assert _client().post(url, {"body": "hi"}, format="json").status_code in (401, 403)
    ok = _client(fan).post(url, {"body": "Great show"}, format="json")
    assert ok.status_code == 201 and ok.json()["author"] == "Member"
    assert "email" not in ok.content.decode()
    assert _client(fan).post(url, {"body": "Great show"}, format="json").status_code == 422  # dup
    assert (
        _client(fan).post(url, {"body": "see http://a.io http://b.io"}, format="json").status_code
        == 422
    )
    listed = _client().get(url).json()
    assert [c["body"] for c in listed["data"]] == ["Great show"]
    cid = ok.json()["id"]
    # another user cannot delete it; the author and the organiser can
    assert _client(stranger).delete(f"{API}/community/comments/{cid}").status_code == 404
    assert _client(owner).delete(f"{API}/community/comments/{cid}").status_code == 204
    assert _client().get(url).json()["data"] == []
    assert PostComment.objects.get(pk=cid).deleted_at is not None


# ── reports and moderation ────────────────────────────────────────────────────
def test_report_post_once_per_user_and_not_your_own(org, owner, fan):
    p = _publish(_client(owner), org)
    url = f"{API}/community/posts/{p['id']}/report"
    body = {"reason": "spam", "description": "ad"}
    assert _client(fan).post(url, body, format="json").status_code == 201
    again = _client(fan).post(url, body, format="json")
    assert again.status_code == 200 and again.json()["already_reported"] is True
    assert PostReport.objects.count() == 1
    assert _client(owner).post(url, body, format="json").status_code == 422
    assert _client(fan).post(url, {"reason": "nope"}, format="json").status_code == 400


def test_moderation_hides_restores_and_dismisses_without_deleting(org, owner, fan, staff):
    p = _publish(_client(owner), org, "Bad post")
    _client(fan).post(f"{API}/community/posts/{p['id']}/report", {"reason": "abuse"}, format="json")
    m = _client(staff)
    queue = m.get(f"{API}/admin/community/post-reports").json()["data"]
    assert len(queue) == 1 and queue[0]["post"]["body"] == "Bad post"
    assert _client(fan).get(f"{API}/admin/community/post-reports").status_code == 403
    rid = queue[0]["id"]
    assert (
        m.post(
            f"{API}/admin/community/post-reports/{rid}", {"action": "hide"}, format="json"
        ).status_code
        == 204
    )
    assert _client().get(f"{API}/community/posts/{p['id']}").status_code == 404
    assert _client().get(f"{API}/organizations/{org.id}/posts").json()["data"] == []
    row = CommunityPost.objects.get(pk=p["id"])
    assert row.status == PostStatus.HIDDEN and row.deleted_at is None  # kept, not deleted
    assert PostReport.objects.get(pk=rid).status == "actioned"
    # the organiser cannot bring it back; the moderator can
    assert _client(owner).post(f"{API}/community/posts/{p['id']}/publish").status_code == 409
    assert (
        m.post(
            f"{API}/admin/community/post-reports/{rid}", {"action": "restore"}, format="json"
        ).status_code
        == 204
    )
    assert _client().get(f"{API}/community/posts/{p['id']}").status_code == 200
    from core.models import AuditLog

    assert AuditLog.objects.filter(action__startswith="community.post_").count() == 2


def test_moderate_comment_report(org, owner, fan, staff, stranger):
    p = _publish(_client(owner), org)
    cid = (
        _client(fan)
        .post(f"{API}/community/posts/{p['id']}/comments", {"body": "rude"}, format="json")
        .json()["id"]
    )
    rep = _client(stranger).post(
        f"{API}/community/comments/{cid}/report", {"reason": "abuse"}, format="json"
    )
    assert rep.status_code == 201
    rid = CommentReport.objects.get().id
    assert (
        _client(staff)
        .post(f"{API}/admin/community/comment-reports/{rid}", {"action": "hide"}, format="json")
        .status_code
        == 204
    )
    assert PostComment.objects.get(pk=cid).status == CommentStatus.HIDDEN
    assert _client().get(f"{API}/community/posts/{p['id']}/comments").json()["data"] == []


# ── notifications ─────────────────────────────────────────────────────────────
def test_publishing_notifies_followers_who_opted_in_exactly_once(
    org, owner, fan, django_capture_on_commit_callbacks, monkeypatch
):
    from apps.notifications.models import NotificationLog, NotificationType

    muted = _user("muted@example.com")
    OrganizationFollow.objects.create(user=muted, organization=org, notify=True, notify_posts=False)
    legacy = _user("legacy@example.com")
    OrganizationFollow.objects.create(
        user=legacy, organization=org, notify=False, notify_posts=True
    )
    c = _client(owner)
    with django_capture_on_commit_callbacks(execute=True):
        p = _publish(c, org, "Big news for everyone")
    sent = NotificationLog.objects.filter(type=NotificationType.COMMUNITY_POST)
    assert sorted(sent.values_list("recipient", flat=True)) == [
        "fan@example.com",
        "legacy@example.com",
    ]
    # editing, archiving and re-publishing the same post tells nobody again
    c.patch(f"{API}/community/posts/{p['id']}/manage", {"body": "Big news, edited"}, format="json")
    c.post(f"{API}/community/posts/{p['id']}/archive")
    with django_capture_on_commit_callbacks(execute=True):
        c.post(f"{API}/community/posts/{p['id']}/publish")
    assert sent.count() == 2


def test_drafts_and_chunk_replays_do_not_notify(
    org, owner, fan, django_capture_on_commit_callbacks
):
    from apps.notifications.handlers import notify_community_post_chunk
    from apps.notifications.models import NotificationLog, NotificationType

    with django_capture_on_commit_callbacks(execute=True):
        _client(owner).post(
            f"{API}/organizations/{org.id}/posts/manage", {"body": "Only a draft"}, format="json"
        )
    assert NotificationLog.objects.filter(type=NotificationType.COMMUNITY_POST).count() == 0
    with django_capture_on_commit_callbacks(execute=True):
        p = _publish(_client(owner), org, "Now public")
    n = NotificationLog.objects.filter(type=NotificationType.COMMUNITY_POST).count()
    assert n == 1
    for _ in range(2):  # a retried or replayed chunk sends nothing new
        notify_community_post_chunk(p["id"], [str(fan.id)])
    assert NotificationLog.objects.filter(type=NotificationType.COMMUNITY_POST).count() == n


def test_hidden_post_is_not_announced(org, owner, fan):
    from apps.notifications.handlers import notify_community_post_chunk
    from apps.notifications.models import NotificationLog

    p = _publish(_client(owner), org, "Soon hidden")
    CommunityPost.objects.filter(pk=p["id"]).update(status=PostStatus.HIDDEN)
    before = NotificationLog.objects.count()
    notify_community_post_chunk(p["id"], [str(fan.id)])
    assert NotificationLog.objects.count() == before


def test_follow_preferences_are_independent(org, fan):
    c = _client(fan)
    r = c.patch(f"{API}/organizations/{org.id}/follow", {"notify_posts": False}, format="json")
    assert r.status_code == 200 and r.json()["notify_posts"] is False and r.json()["notify"] is True
    r = c.patch(f"{API}/organizations/{org.id}/follow", {"notify": False}, format="json")
    assert r.json()["notify"] is False and r.json()["notify_posts"] is False
    assert c.patch(f"{API}/organizations/{org.id}/follow", {}, format="json").status_code == 400
    c.delete(f"{API}/organizations/{org.id}/follow")
    new = c.post(f"{API}/organizations/{org.id}/follow", {"notify": False}, format="json").json()
    assert new["notify_posts"] is True  # a NEW follow defaults to hearing about posts


def test_migration_copies_existing_notify_into_notify_posts():
    import importlib

    from django.apps import apps as django_apps

    mod = importlib.import_module("apps.organizations.migrations.0007_community_posts")
    u1, u2 = _user("m1@example.com"), _user("m2@example.com")
    o = OrganizationRepository().create(owner_id=u1.id, name="Migr Org")
    OrganizationFollow.objects.create(user=u1, organization=o, notify=False, notify_posts=True)
    OrganizationFollow.objects.create(user=u2, organization=o, notify=True, notify_posts=False)
    mod.copy_notify(django_apps, None)
    mod.copy_notify(django_apps, None)  # idempotent
    rows = {
        f.user_id: (f.notify, f.notify_posts)
        for f in OrganizationFollow.objects.filter(organization=o)
    }
    assert rows[u1.id] == (False, False) and rows[u2.id] == (True, True)


_ = (uuid, timedelta, timezone, Organization)
