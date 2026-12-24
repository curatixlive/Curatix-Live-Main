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
