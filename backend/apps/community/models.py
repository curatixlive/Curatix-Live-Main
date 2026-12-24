"""The community's discussion forum.

Everything else on the community page is a READ across other modules'
tables (the organization, its events, its reviews, its roster). The forum is
the one thing that belongs to this module: a post is somebody speaking to an
organizer's community, and nothing else owns that fact.

Two levels only — a post and its replies — because deep threading makes a page
nobody can follow on a phone and is not what a venue's follower base is for.
A removed post is HIDDEN, never deleted: the row is the audit trail for abuse
reports, and replies hang off it.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

BODY_MAX = 1000


class ForumPost(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="forum_posts"
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="forum_posts"
    )
    #: Null for a top-level post; set for a reply. Replies cannot be replied to.
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.CASCADE, related_name="replies"
    )
    body = models.TextField(max_length=BODY_MAX)
    is_hidden = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "community_forum_post"
        indexes = [
            # The list query: one organization's top-level posts, newest first.
            models.Index(
                fields=["organization", "-created_at"],
                name="forum_org_recent_idx",
                condition=models.Q(parent__isnull=True, is_hidden=False),
            ),
            models.Index(fields=["parent", "created_at"], name="forum_replies_idx"),
        ]

    def __str__(self) -> str:
        return f"Post {self.id}"


class OrganizerProfileDay(models.Model):
    """How often an organiser's public profile was visited — one row per
    organisation per platform (IST) day.

    The same shape and the same reasoning as `events.EventEngagementDay`: the
    browser reports it (the public read is edge-cached, so a server counter
    would count cache misses), a daily counter instead of a row per visit, and
    NOTHING personal is kept — no user, no IP, no user agent, no session id.

    Separate columns per kind, never one blended number: `profile_visits` is
    written now; `post_views` and `video_plays` arrive with the features that
    produce them, so a visit is never mistaken for a play.

    INDICATIVE, not audited: anonymous and replayable. Client dedupe, a
    per-beacon server dedupe (`beacon_id`), a user-agent screen and a per-IP
    throttle BOUND inflation; they do not prevent it. Nothing about money is
    decided by these figures, and the dashboard labels them "estimated".
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="profile_days",
        db_index=False,
    )
    date = models.DateField()
    profile_visits = models.PositiveIntegerField(default=0)
    post_views = models.PositiveIntegerField(default=0)
    video_plays = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = "community_organizer_profile_day"
        constraints = [
            # The upsert's conflict target AND the dashboard's per-organisation
            # range scan (organization leads the index).
            models.UniqueConstraint(
                fields=["organization", "date"], name="profile_day_org_date_uniq"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.organization_id} {self.date}"


# ═══════════════════════════════════════════════════════════════════════════
# Phase 2 — the organiser's own posts (announcements, updates, photographs).
#
# NOT the forum above. A `ForumPost` is a FOLLOWER speaking to the community; a
# `CommunityPost` is the ORGANISER speaking to its followers. Different
# author, different moderation, different read model — merging them would mean
# every query carrying a "which kind" filter forever.
# ═══════════════════════════════════════════════════════════════════════════

POST_BODY_MAX = 2000
COMMENT_BODY_MAX = 500
POST_MEDIA_MAX = 6


class PostStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    PUBLISHED = "published", "Published"
    #: Taken down by moderation. The row stays — it is the evidence for the report.
    HIDDEN = "hidden", "Hidden by moderation"
    #: Withdrawn by its own author. Reversible (back to draft).
    ARCHIVED = "archived", "Archived"


class ReportReason(models.TextChoices):
    SPAM = "spam", "Spam or scam"
    ABUSE = "abuse", "Abusive or hateful"
    MISLEADING = "misleading", "Misleading or fraudulent"
    INAPPROPRIATE = "inappropriate", "Inappropriate content"
    OTHER = "other", "Something else"


class ReportStatus(models.TextChoices):
    OPEN = "open", "Open"
    ACTIONED = "actioned", "Content hidden"
    DISMISSED = "dismissed", "Dismissed"


class CommunityPost(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="community_posts"
    )
    #: The ACTUAL author — a delegated community manager is attributed as
    #: themselves, never as the organiser.
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="community_posts"
    )
    body = models.TextField(max_length=POST_BODY_MAX)
    #: sha256 of the normalised body — duplicate-content detection without
    #: scanning text.
    body_hash = models.CharField(max_length=64, blank=True, default="")
    status = models.CharField(
        max_length=12, choices=PostStatus.choices, default=PostStatus.DRAFT, db_index=False
    )
    is_pinned = models.BooleanField(default=False)
    #: A video post REFERENCES a showcased video; it never stores a URL itself.
    video = models.ForeignKey(
        "community.OrganizerVideo",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    #: Set ONCE, when the post first goes public. It is what orders the feed and
    #: what the "notify followers" rule keys on, so an edit never moves a post
    #: and never re-announces it.
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    #: Soft delete.
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "community_post"
        indexes = [
            # The public feed: one organisation's published posts, newest first.
            models.Index(
                fields=["organization", "-published_at", "-id"],
                name="cpost_feed_idx",
                condition=models.Q(status="published", deleted_at__isnull=True),
            ),
            # The organiser's own list (every status).
            models.Index(fields=["organization", "-created_at"], name="cpost_manage_idx"),
            models.Index(fields=["organization", "body_hash"], name="cpost_dup_idx"),
        ]

    def __str__(self) -> str:
        return f"CommunityPost {self.id}"


class PostMedia(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    post = models.ForeignKey(CommunityPost, on_delete=models.CASCADE, related_name="media")
    #: "image" today. A column rather than an assumption so Phase 3's video
    #: reference does not need a new table to say what a row is.
    kind = models.CharField(max_length=10, default="image")
    url = models.CharField(max_length=500)
    thumbnail_url = models.CharField(max_length=500, blank=True, default="")
    #: REQUIRED by the API (collected before the bytes go up), permissive here
    #: so a backfill survives — the `EventMedia` split.
    alt_text = models.CharField(max_length=200, blank=True, default="")
    position = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "community_post_media"
        ordering = ["position", "created_at"]
        indexes = [models.Index(fields=["post", "position"], name="cpost_media_idx")]

    def __str__(self) -> str:
        return f"PostMedia {self.post_id}"


class PostLike(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    post = models.ForeignKey(CommunityPost, on_delete=models.CASCADE, related_name="likes")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_post_likes"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "community_post_like"
        constraints = [
            # The idempotency guard: two presses of the heart are one like.
            models.UniqueConstraint(fields=["post", "user"], name="post_like_unique"),
        ]
        indexes = [models.Index(fields=["user", "-created_at"], name="post_like_user_idx")]

    def __str__(self) -> str:
        return f"PostLike {self.post_id}"


class CommentStatus(models.TextChoices):
    VISIBLE = "visible", "Visible"
    HIDDEN = "hidden", "Hidden by moderation"


class PostComment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    post = models.ForeignKey(CommunityPost, on_delete=models.CASCADE, related_name="comments")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="community_comments"
    )
    body = models.TextField(max_length=COMMENT_BODY_MAX)
    status = models.CharField(
        max_length=10, choices=CommentStatus.choices, default=CommentStatus.VISIBLE
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "community_post_comment"
        indexes = [
            models.Index(
                fields=["post", "-created_at", "-id"],
                name="pcomment_feed_idx",
                condition=models.Q(status="visible", deleted_at__isnull=True),
            ),
        ]

    def __str__(self) -> str:
        return f"PostComment {self.post_id}"


class PostReport(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    post = models.ForeignKey(CommunityPost, on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="community_post_reports"
    )
    reason = models.CharField(max_length=15, choices=ReportReason.choices)
    description = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(
        max_length=10, choices=ReportStatus.choices, default=ReportStatus.OPEN
    )
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        db_table = "community_post_report"
        constraints = [
            models.UniqueConstraint(fields=["post", "reporter"], name="post_report_unique"),
        ]
        indexes = [models.Index(fields=["status", "created_at"], name="post_report_queue_idx")]

    def __str__(self) -> str:
        return f"PostReport {self.post_id}"


class CommentReport(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    comment = models.ForeignKey(PostComment, on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="community_comment_reports",
    )
    reason = models.CharField(max_length=15, choices=ReportReason.choices)
    description = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(
        max_length=10, choices=ReportStatus.choices, default=ReportStatus.OPEN
    )
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="+",
    )

    class Meta:
        db_table = "community_comment_report"
        constraints = [
            models.UniqueConstraint(fields=["comment", "reporter"], name="comment_report_unique"),
        ]
        indexes = [models.Index(fields=["status", "created_at"], name="comment_report_queue_idx")]

    def __str__(self) -> str:
        return f"CommentReport {self.comment_id}"


# ═══════════════════════════ Phase 3 ═════════════════════════════════════════
VIDEO_TITLE_MAX = 120
VIDEO_DESC_MAX = 500
RESPONSE_BODY_MAX = 1000
TEAM_BIO_MAX = 400
TEAM_MAX = 24
VIDEOS_MAX = 60


class VideoCategory(models.TextChoices):
    HIGHLIGHT = "highlight", "Event highlight"
    TRAILER = "trailer", "Trailer"
    INTERVIEW = "interview", "Interview"
    BEHIND_THE_SCENES = "behind_the_scenes", "Behind the scenes"
    OTHER = "other", "Other"


class VideoStatus(models.TextChoices):
    DRAFT = "draft", "Draft"
    PUBLISHED = "published", "Published"


class OrganizerVideo(models.Model):
    """A video an organiser showcases. A LINK to YouTube/Vimeo, never an upload
    (see `core/video_embeds.py` for why); the embed URL is built server-side from
    a validated id and the pasted link is never stored.

    A video post references this row — it never copies a URL — so removing or
    editing the video changes every place it appears.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="community_videos"
    )
    title = models.CharField(max_length=VIDEO_TITLE_MAX)
    description = models.CharField(max_length=VIDEO_DESC_MAX, blank=True, default="")
    provider = models.CharField(max_length=16)
    video_id = models.CharField(max_length=32)
    embed_url = models.URLField(max_length=300)
    watch_url = models.URLField(max_length=300)
    thumbnail_url = models.URLField(max_length=300, blank=True, default="")
    is_vertical = models.BooleanField(default=False)
    category = models.CharField(
        max_length=24, choices=VideoCategory.choices, default=VideoCategory.HIGHLIGHT
    )
    #: Optional link to one of the organiser's OWN events (checked in the service).
    event = models.ForeignKey(
        "events.Event", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    is_featured = models.BooleanField(default=False)
    position = models.PositiveIntegerField(default=0)
    status = models.CharField(
        max_length=12, choices=VideoStatus.choices, default=VideoStatus.PUBLISHED
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "community_video"
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "provider", "video_id"],
                name="cvideo_unique_per_org",
                condition=models.Q(deleted_at__isnull=True),
            ),
        ]
        indexes = [
            models.Index(
                fields=["organization", "-is_featured", "position", "-created_at"],
                name="cvideo_public_idx",
                condition=models.Q(status="published", deleted_at__isnull=True),
            ),
        ]

    def __str__(self) -> str:
        return f"OrganizerVideo {self.id}"


class ReviewResponse(models.Model):
    """The organiser's one official reply to a review. The review itself is
    never touched; the reply is a separate row rendered beneath it, labelled."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    review = models.OneToOneField(
        "reviews.EventReview", on_delete=models.CASCADE, related_name="official_response"
    )
    #: The actual writer (Phase 4 delegates attribute honestly).
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="review_responses"
    )
    body = models.TextField(max_length=RESPONSE_BODY_MAX)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "community_review_response"

    def __str__(self) -> str:
        return f"ReviewResponse {self.review_id}"


class ReviewReport(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    review = models.ForeignKey(
        "reviews.EventReview", on_delete=models.CASCADE, related_name="community_reports"
    )
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+"
    )
    reason = models.CharField(max_length=16, choices=ReportReason.choices)
    description = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(
        max_length=12, choices=ReportStatus.choices, default=ReportStatus.OPEN
    )
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    resolved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )

    class Meta:
        db_table = "community_review_report"
        constraints = [
            models.UniqueConstraint(fields=["review", "reporter"], name="review_report_unique")
        ]
        indexes = [models.Index(fields=["status", "created_at"], name="rreport_queue_idx")]

    def __str__(self) -> str:
        return f"ReviewReport {self.review_id}"


class TeamStatus(models.TextChoices):
    PENDING = "pending", "Waiting for approval"
    APPROVED = "approved", "Approved"
    REJECTED = "rejected", "Rejected"


class OrganizerTeamMember(models.Model):
    """A person shown on the organiser's PUBLIC team page.

    Deliberately NOT `events.CrewMember` (an event lineup label that hangs off
    one night): this is the organisation's own standing team, shown on its
    profile, and — because it names real people with photographs — a platform
    operator approves it before it is public. Editing an approved member's
    public fields sends it back to review.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization", on_delete=models.CASCADE, related_name="team_members"
    )
    name = models.CharField(max_length=100)
    role = models.CharField(max_length=100)
    bio = models.CharField(max_length=TEAM_BIO_MAX, blank=True, default="")
    photo_url = models.URLField(max_length=500, blank=True, default="")
    photo_alt = models.CharField(max_length=200, blank=True, default="")
    status = models.CharField(max_length=12, choices=TeamStatus.choices, default=TeamStatus.PENDING)
    position = models.PositiveIntegerField(default=0)
    rejection_reason = models.CharField(max_length=200, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+"
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = "community_team_member"
        indexes = [
            models.Index(
                fields=["organization", "position", "created_at"],
                name="cteam_public_idx",
                condition=models.Q(status="approved", deleted_at__isnull=True),
            ),
            models.Index(fields=["status", "created_at"], name="cteam_queue_idx"),
        ]

    def __str__(self) -> str:
        return f"OrganizerTeamMember {self.id}"


# ── Phase 4: delegated community management and pinned events ───────────────

#: Pinned events on the public page. Three, because a "featured" slot that
#: holds a dozen stops meaning anything.
FEATURED_EVENTS_MAX = 3


class CommunityManager(models.Model):
    """Somebody the organisation's owner has let run the COMMUNITY PAGE only.

    Deliberately NOT `events.OrganizationCrew`: that row grants event-day
    powers (check-in, bookings, optionally finance). This one grants exactly
    what `permissions.can_manage_community` checks — posts, videos, team
    entries, review replies and the page's profile — and NOTHING else. No
    payments, payouts, refunds, bookings, settings or the delegation itself
    (only the owner or staff can grant or revoke).

    A revoked grant stays as a row with `revoked_at` set: it is the audit
    record of who had access and when it ended. Re-granting adds a new row, so
    the uniqueness is over ACTIVE grants only.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="community_managers",
        db_index=False,
    )
    user = models.ForeignKey(
        "accounts.User", on_delete=models.CASCADE, related_name="community_manager_roles"
    )
    granted_by = models.ForeignKey(
        "accounts.User", on_delete=models.PROTECT, related_name="community_grants_made"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(
        "accounts.User",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="community_grants_revoked",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["organization", "user"],
                condition=models.Q(revoked_at__isnull=True),
                name="cmanager_one_active_grant",
            ),
        ]
        indexes = [
            # `can_manage_community` asks exactly this, on every manager request.
            models.Index(
                fields=["user", "organization"],
                condition=models.Q(revoked_at__isnull=True),
                name="cmanager_active_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} manages {self.organization_id}"


class FeaturedEvent(models.Model):
    """An upcoming event the organiser pins to the top of their public page.

    Reuses `events.Event` — nothing about an event is copied. A pin is only a
    pointer plus an order, so an event that stops being public simply stops
    appearing (the public read filters through the same visibility predicate as
    the rest of the page); the row is not what makes it visible.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    organization = models.ForeignKey(
        "organizations.Organization",
        on_delete=models.CASCADE,
        related_name="featured_events",
        db_index=False,
    )
    event = models.ForeignKey(
        "events.Event", on_delete=models.CASCADE, related_name="community_pins"
    )
    position = models.PositiveSmallIntegerField(default=0)
    created_by = models.ForeignKey(
        "accounts.User", on_delete=models.PROTECT, related_name="community_pins_made"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "event"], name="cfeatured_unique"),
        ]
        indexes = [models.Index(fields=["organization", "position"], name="cfeatured_org_idx")]

    def __str__(self) -> str:
        return f"{self.event_id} pinned for {self.organization_id}"
