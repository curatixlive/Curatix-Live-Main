"""Phase 3: videos, video posts, review responses/reports, team, video-play beacon."""

from __future__ import annotations

import io
import uuid
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.repositories import UserRepository
from apps.community import post_services
from apps.community.models import (
    OrganizerProfileDay,
    OrganizerTeamMember,
    OrganizerVideo,
    ReviewReport,
    ReviewResponse,
)
from apps.events.models import Event, EventStatus
from apps.events.repositories import EventRepository
from apps.events.slugs import event_slug
from apps.organizations.repositories import OrganizationRepository
from apps.reviews.models import EventReview, ReviewStatus

pytestmark = pytest.mark.django_db
API = "/api/v1"
YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
YT2 = "https://youtu.be/aqz-KE-bpKQ"


@pytest.fixture(autouse=True)
def _isolate(monkeypatch):
    from config.di import cache_port

    cache_port.cache_clear()
    monkeypatch.setattr(post_services._Cooldown, "hit", lambda *a, **k: None)
    yield
    cache_port.cache_clear()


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


def _c(user=None):
    c = APIClient()
    if user is not None:
        c.force_authenticate(user)
    return c


@pytest.fixture
def owner():
    return _user("sc-owner@example.com")


@pytest.fixture
def org(owner):
    return OrganizationRepository().create(owner_id=owner.id, name="Showcase Org")


@pytest.fixture
def other_org():
    o = _user("other-owner@example.com")
    return OrganizationRepository().create(owner_id=o.id, name="Other Org")


@pytest.fixture
def stranger():
    return _user("sc-stranger@example.com")


@pytest.fixture
def staff():
    return _user("sc-staff@example.com", is_staff=True)


def _event(org, title="Show"):
    start = timezone.now() - timedelta(days=3)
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
    Event.objects.filter(pk=e.id).update(status=EventStatus.LIVE)
    e.refresh_from_db()
    return e


def _png():
    buf = io.BytesIO()
    Image.new("RGB", (400, 500), (30, 90, 200)).save(buf, format="PNG")
    return SimpleUploadedFile("p.png", buf.getvalue(), content_type="image/png")


def _video(client, org, url=YT, **extra):
    r = client.post(
        f"{API}/organizations/{org.id}/videos/manage",
        {"title": "Aftermovie", "url": url, **extra},
        format="json",
    )
    assert r.status_code == 201, r.content
    return r.json()


# ── videos ────────────────────────────────────────────────────────────────────
def test_video_is_validated_and_the_embed_is_ours_not_the_pasted_link(org, owner):
    c = _c(owner)
    v = _video(c, org, "https://youtube.com/watch?v=dQw4w9WgXcQ&list=evil&x=<script>")
    assert v["embed_url"] == "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
    assert "list=" not in str(v) and "<script" not in str(v)
    assert v["thumbnail_url"].endswith("/dQw4w9WgXcQ/hqdefault.jpg")
    for bad in ("https://evil.example/video", "javascript:alert(1)", "not a link", ""):
        r = c.post(
            f"{API}/organizations/{org.id}/videos/manage", {"title": "x", "url": bad}, format="json"
        )
        assert r.status_code in (400, 422), bad
    # the same video twice on one page is refused
    dup = c.post(
        f"{API}/organizations/{org.id}/videos/manage", {"title": "again", "url": YT}, format="json"
    )
    assert dup.status_code == 422 and dup.json()["error"]["code"] == "invalid_video"


def test_only_published_videos_are_public_and_nothing_private_leaks(org, owner):
    c = _c(owner)
    pub = _video(c, org, YT)
    _video(c, org, YT2, publish=False)
    feed = _c().get(f"{API}/organizations/{org.id}/videos")
    assert feed.status_code == 200 and "public" in feed["Cache-Control"]
    assert [v["id"] for v in feed.json()["data"]] == [pub["id"]]
    text = feed.content.decode()
    assert "sc-owner@example.com" not in text and "status" not in feed.json()["data"][0]


def test_manage_videos_needs_the_organiser(org, owner, stranger):
    v = _video(_c(owner), org)
    assert _c(stranger).get(f"{API}/organizations/{org.id}/videos/manage").status_code == 403
    assert _c().get(f"{API}/organizations/{org.id}/videos/manage").status_code in (401, 403)
    s = _c(stranger)
    assert (
        s.patch(f"{API}/community/videos/{v['id']}", {"title": "hax"}, format="json").status_code
        == 404
    )
    assert s.delete(f"{API}/community/videos/{v['id']}").status_code == 404
    assert OrganizerVideo.objects.get(pk=v["id"]).deleted_at is None


def test_feature_limit_event_link_and_draft_rules(org, owner, other_org):
    c = _c(owner)
    urls = [YT, YT2, "https://youtu.be/abcdefghijk", "https://youtu.be/ABCDEFGHIJK"]
    ids = [_video(c, org, u)["id"] for u in urls]
    for i in ids[:3]:
        assert (
            c.patch(f"{API}/community/videos/{i}", {"is_featured": True}, format="json").status_code
            == 200
        )
    r = c.patch(f"{API}/community/videos/{ids[3]}", {"is_featured": True}, format="json")
    assert r.status_code == 422
    feed = _c().get(f"{API}/organizations/{org.id}/videos").json()["data"]
    assert {v["id"] for v in feed[:3]} == set(ids[:3])  # featured first
    # linking another organiser's event is refused, your own is fine
    foreign = _event(other_org)
    mine = _event(org)
    assert (
        c.patch(
            f"{API}/community/videos/{ids[0]}", {"event_id": str(foreign.id)}, format="json"
        ).status_code
        == 422
    )
    ok = c.patch(f"{API}/community/videos/{ids[0]}", {"event_id": str(mine.id)}, format="json")
    assert ok.status_code == 200 and ok.json()["event"]["title"] == "Show"
    # drafting unfeatures
    d = c.patch(f"{API}/community/videos/{ids[0]}", {"status": "draft"}, format="json").json()
    assert d["is_featured"] is False


def test_reorder_and_delete(org, owner):
    c = _c(owner)
    a, b = _video(c, org, YT)["id"], _video(c, org, YT2)["id"]
    assert c.put(
        f"{API}/organizations/{org.id}/videos/order", {"ids": [b, a]}, format="json"
    ).json() == {"updated": 2}
    assert [v["id"] for v in _c().get(f"{API}/organizations/{org.id}/videos").json()["data"]] == [
        b,
        a,
    ]
    assert c.delete(f"{API}/community/videos/{a}").status_code == 204
    assert [v["id"] for v in _c().get(f"{API}/organizations/{org.id}/videos").json()["data"]] == [b]
    assert OrganizerVideo.objects.filter(pk=a).exists()  # soft


def test_video_post_references_the_video_and_vanishes_when_it_is_withdrawn(org, owner, other_org):
    c = _c(owner)
    v = _video(c, org)
    r = c.post(
        f"{API}/organizations/{org.id}/posts/manage",
        {"body": "Watch this", "publish": True, "video_id": v["id"]},
        format="json",
    )
    assert r.status_code == 201 and r.json()["video"]["embed_url"] == v["embed_url"]
    feed = _c().get(f"{API}/organizations/{org.id}/posts").json()["data"][0]
    assert feed["video"]["id"] == v["id"]
    # somebody else's video, or a draft, cannot be attached
    foreign = _video(_c(other_org.owner), other_org, YT2)
    bad = c.post(
        f"{API}/organizations/{org.id}/posts/manage",
        {"body": "Sneaky", "video_id": foreign["id"]},
        format="json",
    )
    assert bad.status_code == 422
    # unpublish: the post stays, the player is gone
    c.patch(f"{API}/community/videos/{v['id']}", {"status": "draft"}, format="json")
    again = _c().get(f"{API}/organizations/{org.id}/posts").json()["data"][0]
    assert again["video"] is None and again["body"] == "Watch this"


# ── video play analytics ──────────────────────────────────────────────────────
def test_video_play_beacon_counts_once_and_is_separate_from_visits(org):
    url = f"{API}/organizations/{org.id}/engagement"
    ua = {"HTTP_USER_AGENT": "Mozilla/5.0 (Macintosh) Chrome/120 Safari/537"}
    bid = str(uuid.uuid4())
    c = _c()
    for _ in range(3):  # a replay is one play
        assert (
            c.post(url, {"beacon_id": bid, "kind": "video_play"}, format="json", **ua).status_code
            == 204
        )
    assert (
        c.post(url, {"beacon_id": bid}, format="json", **ua).status_code == 204
    )  # same id, a visit
    row = OrganizerProfileDay.objects.get(organization=org)
    assert (row.video_plays, row.profile_visits) == (1, 1)
    assert (
        c.post(url, {"beacon_id": bid, "kind": "nonsense"}, format="json", **ua).status_code == 400
    )
    # machines count as nothing
    c.post(
        url,
        {"beacon_id": str(uuid.uuid4()), "kind": "video_play"},
        format="json",
        HTTP_USER_AGENT="Googlebot/2.1",
    )
    assert OrganizerProfileDay.objects.get(organization=org).video_plays == 1


# ── review responses and reports ──────────────────────────────────────────────
@pytest.fixture
def review(org):
    reviewer = _user("reviewer@example.com", full_name="Ravi Kumar")
    return EventReview.objects.create(
        event=_event(org), user=reviewer, rating=1, body="Terrible night", verified_attendee=True
    )


def test_organiser_replies_once_edits_and_removes_without_touching_the_review(
    org, owner, review, stranger
):
    url = f"{API}/community/reviews/{review.id}/response"
    assert _c(stranger).put(url, {"body": "hi"}, format="json").status_code == 404
    c = _c(owner)
    assert c.put(url, {"body": "  "}, format="json").status_code == 400
    assert (
        c.put(url, {"body": "We are sorry, please write to us."}, format="json").status_code == 200
    )
    assert c.put(url, {"body": "Edited reply"}, format="json").status_code == 200
    assert ReviewResponse.objects.filter(review=review).count() == 1
    body = _c().get(f"{API}/organizations/{org.id}/community").json()
    latest = body["reviews"]["latest"][0]
    assert latest["response"]["body"] == "Edited reply" and latest["body"] == "Terrible night"
    review.refresh_from_db()
    assert review.status == ReviewStatus.PUBLISHED and review.rating == 1
    assert c.delete(url).status_code == 204
    assert ReviewResponse.objects.count() == 0
    review.refresh_from_db()
    assert review.body == "Terrible night"  # an organiser cannot remove a negative review


def test_review_report_is_for_the_reviewed_organiser_and_not_duplicated(
    org, owner, review, stranger, other_org
):
    url = f"{API}/community/reviews/{review.id}/report"
    body = {"reason": "misleading", "description": "Not at our event"}
    assert _c(stranger).post(url, body, format="json").status_code == 404
    assert _c(other_org.owner).post(url, body, format="json").status_code == 404
    assert _c(owner).post(url, {"reason": "nope"}, format="json").status_code == 400
    assert _c(owner).post(url, body, format="json").status_code == 201
    again = _c(owner).post(url, body, format="json")
    assert again.status_code == 200 and again.json()["already_reported"] is True
    assert ReviewReport.objects.count() == 1


def test_admin_hides_reported_review_and_counters_stay_honest(org, owner, review, staff):
    Event.objects.filter(pk=review.event_id).update(rating_sum=review.rating, rating_count=1)
    _c(owner).post(
        f"{API}/community/reviews/{review.id}/report", {"reason": "abuse"}, format="json"
    )
    m = _c(staff)
    q = m.get(f"{API}/admin/community/review-reports").json()["data"]
    assert len(q) == 1 and q[0]["review"]["body"] == "Terrible night"
    assert _c(owner).get(f"{API}/admin/community/review-reports").status_code == 403
    rid = q[0]["id"]
    assert (
        _c(owner)
        .post(f"{API}/admin/community/review-reports/{rid}", {"action": "hide"}, format="json")
        .status_code
        == 403
    )
    assert (
        m.post(
            f"{API}/admin/community/review-reports/{rid}", {"action": "hide"}, format="json"
        ).status_code
        == 204
    )
    review.refresh_from_db()
    ev = Event.objects.get(pk=review.event_id)
    assert review.status == ReviewStatus.HIDDEN and (ev.rating_sum, ev.rating_count) == (0, 0)
    assert ReviewReport.objects.get(pk=rid).status == "actioned"
    from core.models import AuditLog

    assert AuditLog.objects.filter(action="community.review_hide").count() == 1


def test_dismissed_report_leaves_the_review_up(org, owner, review, staff):
    _c(owner).post(f"{API}/community/reviews/{review.id}/report", {"reason": "spam"}, format="json")
    rid = ReviewReport.objects.get().id
    _c(staff).post(
        f"{API}/admin/community/review-reports/{rid}", {"action": "dismiss"}, format="json"
    )
    review.refresh_from_db()
    assert review.status == ReviewStatus.PUBLISHED


# ── team ──────────────────────────────────────────────────────────────────────
def _member(c, org, **extra):
    r = c.post(
        f"{API}/organizations/{org.id}/community-team/manage",
        {"name": "Asha Rao", "role": "Festival director", "bio": "Runs the show.", **extra},
        format="json",
    )
    assert r.status_code == 201, r.content
    return r.json()


def test_team_member_is_private_until_a_moderator_approves(org, owner, staff):
    c = _c(owner)
    m = _member(c, org)
    assert m["status"] == "pending"
    assert _c().get(f"{API}/organizations/{org.id}/community-team").json()["data"] == []
    q = _c(staff).get(f"{API}/admin/community/team").json()["data"]
    assert [x["id"] for x in q] == [m["id"]]
    assert _c(owner).get(f"{API}/admin/community/team").status_code == 403
    assert (
        _c(owner)
        .post(f"{API}/admin/community/team/{m['id']}", {"approve": True}, format="json")
        .status_code
        == 403
    )
    r = _c(staff).post(f"{API}/admin/community/team/{m['id']}", {"approve": True}, format="json")
    assert r.status_code == 200 and r.json()["status"] == "approved"
    pub = _c().get(f"{API}/organizations/{org.id}/community-team")
    assert [x["name"] for x in pub.json()["data"]] == ["Asha Rao"]
    assert (
        "status" not in pub.json()["data"][0] and "sc-owner@example.com" not in pub.content.decode()
    )


def test_editing_an_approved_member_sends_it_back_to_review(org, owner, staff):
    c = _c(owner)
    m = _member(c, org)
    _c(staff).post(f"{API}/admin/community/team/{m['id']}", {"approve": True}, format="json")
    r = c.patch(f"{API}/community/team/{m['id']}", {"role": "Chairperson"}, format="json")
    assert r.json()["status"] == "pending"
    assert _c().get(f"{API}/organizations/{org.id}/community-team").json()["data"] == []


def test_rejection_needs_a_reason_and_is_shown_to_the_organiser(org, owner, staff):
    m = _member(_c(owner), org)
    s = _c(staff)
    assert (
        s.post(
            f"{API}/admin/community/team/{m['id']}", {"approve": False}, format="json"
        ).status_code
        == 422
    )
    s.post(
        f"{API}/admin/community/team/{m['id']}",
        {"approve": False, "reason": "Use a real photo"},
        format="json",
    )
    mine = _c(owner).get(f"{API}/organizations/{org.id}/community-team/manage").json()["data"][0]
    assert mine["status"] == "rejected" and mine["rejection_reason"] == "Use a real photo"


def test_team_photo_needs_alt_text_a_real_image_and_ownership(org, owner, stranger, storage):
    c = _c(owner)
    m = _member(c, org)
    url = f"{API}/community/team/{m['id']}/photo"
    assert c.post(url, {"image": _png()}, format="multipart").status_code == 400
    bad = SimpleUploadedFile("x.png", b"definitely not an image", content_type="image/png")
    assert c.post(url, {"image": bad, "alt_text": "Asha"}, format="multipart").status_code in (
        400,
        422,
    )
    ok = c.post(url, {"image": _png(), "alt_text": "Asha smiling on stage"}, format="multipart")
    assert ok.status_code == 200 and ok.json()["photo_alt"] == "Asha smiling on stage"
    assert len(storage.objects) == 1
    assert (
        _c(stranger).post(url, {"image": _png(), "alt_text": "x"}, format="multipart").status_code
        == 404
    )


def test_team_validation_limits_and_ownership(org, owner, stranger):
    c = _c(owner)
    assert (
        c.post(
            f"{API}/organizations/{org.id}/community-team/manage",
            {"name": "", "role": "x"},
            format="json",
        ).status_code
        == 400
    )
    r = c.post(
        f"{API}/organizations/{org.id}/community-team/manage",
        {"name": "A", "role": "B", "bio": "see http://spam.io"},
        format="json",
    )
    assert r.status_code == 422
    assert (
        _c(stranger)
        .post(
            f"{API}/organizations/{org.id}/community-team/manage",
            {"name": "A", "role": "B"},
            format="json",
        )
        .status_code
        == 403
    )
    m = _member(c, org)
    assert _c(stranger).delete(f"{API}/community/team/{m['id']}").status_code == 404
    assert c.delete(f"{API}/community/team/{m['id']}").status_code == 204
    assert OrganizerTeamMember.objects.get(pk=m["id"]).deleted_at is not None


def test_team_is_separate_from_event_crew(org):
    from apps.events.models import CrewMember

    assert OrganizerTeamMember._meta.db_table != CrewMember._meta.db_table
    assert not any(
        f.related_model is CrewMember
        for f in OrganizerTeamMember._meta.get_fields()
        if f.is_relation
    )


def test_public_reads_do_not_grow_with_rows(org, owner, django_assert_max_num_queries):
    c = _c(owner)
    for i in range(5):
        _video(c, org, f"https://youtu.be/abcdefghij{i}")
    with django_assert_max_num_queries(4):
        assert _c().get(f"{API}/organizations/{org.id}/videos").status_code == 200
    with django_assert_max_num_queries(4):
        assert _c().get(f"{API}/organizations/{org.id}/community-team").status_code == 200
