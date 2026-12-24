"""Business rules for organiser posts, engagement and moderation (Phase 2).

Rules live HERE, never in a view: who may publish, what a post may contain,
how fast, and what moderation may do. Everything is enforced on the backend —
the frontend hiding a button is a courtesy, not a control.

Rate-limit failure strategy (documented, as the project requires): the
per-user cooldowns use `CachePort.add`. If the cache is unreachable they FAIL
OPEN — a Redis outage must not stop an organiser announcing a show or a fan
commenting. The durable guards that do not need the cache still hold:
body-length, link and duplicate-content checks, the per-view `WriteThrottle`
(itself fail-open, see `core.throttling`), and the unique constraints.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import logging
import re
import uuid
from collections.abc import Callable
from typing import Any

from django.core.files.uploadedfile import UploadedFile
from django.utils import timezone

from apps.organizations.exceptions import OrganizationNotFoundError
from apps.organizations.repositories import OrganizationFollowRepository, OrganizationRepository
from core import events
from core.audit import record_audit
from core.errors import ConflictError
from core.ports.cache_port import CachePort
from core.ports.storage_port import StoragePort
from core.unit_of_work import UnitOfWork

from .exceptions import (
    CommentNotFoundError,
    InvalidPostError,
    MustFollowToCommentError,
    NotCommunityManagerError,
    PostNotFoundError,
    PostStateError,
    RateLimitedError,
)
from .models import (
    COMMENT_BODY_MAX,
    POST_BODY_MAX,
    POST_MEDIA_MAX,
    CommentStatus,
    CommunityPost,
    PostComment,
    PostMedia,
    PostStatus,
    ReportReason,
    ReportStatus,
)
from .permissions import can_manage_community
from .post_repositories import PINNED_MAX, CommunityPostRepository

_URL = re.compile(r"(https?://|www\.)", re.IGNORECASE)

POST_MAX_LINKS = 3
COMMENT_MAX_LINKS = 1
POST_COOLDOWN_SECONDS = 20
COMMENT_COOLDOWN_SECONDS = 8
DUPLICATE_WINDOW = dt.timedelta(hours=24)
ALT_TEXT_MAX = 200


def normalise(body: str) -> str:
    return " ".join((body or "").split())


def body_hash(body: str) -> str:
    return hashlib.sha256(normalise(body).lower().encode()).hexdigest()


def _validate_text(body: str, *, limit: int, max_links: int, what: str) -> str:
    text = (body or "").strip()
    if not text:
        raise InvalidPostError(f"Write something first — a {what} cannot be empty.")
    if len(text) > limit:
        raise InvalidPostError(f"Keep it under {limit} characters (this is {len(text)}).")
    if len(_URL.findall(text)) > max_links:
        raise InvalidPostError(
            f"Too many links — a {what} can carry at most {max_links}."
            if max_links
            else f"Links are not allowed in a {what}."
        )
    return text


class _Cooldown:
    def __init__(self, cache: CachePort) -> None:
        self._cache = cache

    def hit(self, key: str, seconds: int, message: str) -> None:
        try:
            fresh = self._cache.add(key, 1, timeout_seconds=seconds)
        except Exception:  # fail OPEN — see the module docstring
            logging.getLogger(__name__).warning("community.cooldown_cache_down", extra={"key": key})
            return
        if not fresh:
            raise RateLimitedError(message, retry_after_seconds=seconds)


class PostService:
    """The organiser's side: create, edit, publish, pin, archive, delete, media."""

    def __init__(
        self,
        *,
        posts: CommunityPostRepository,
        organizations: OrganizationRepository,
        cache: CachePort,
        storage: StoragePort,
        clock: Callable[[], dt.datetime] = timezone.now,
    ) -> None:
        self._posts = posts
        self._organizations = organizations
        self._cooldown = _Cooldown(cache)
        self._storage = storage
        self._clock = clock

    # ── authorisation ────────────────────────────────────────────────────────
    def _org_for_manage(self, organization_id, actor):
        org = self._organizations.get_active_by_id(organization_id)
        if org is None:
            raise OrganizationNotFoundError(str(organization_id))
        if not can_manage_community(actor, org):
            raise NotCommunityManagerError("You cannot manage this organiser's community.")
        return org

    def _post_for_manage(self, post_id, actor) -> CommunityPost:
        post = self._posts.get(post_id)
        # An unknown post and somebody else's post answer identically.
        if post is None or not can_manage_community(actor, post.organization):
            raise PostNotFoundError("No such post.")
        return post

    def _check_duplicate(self, organization_id, text: str, *, exclude_id=None) -> str:
        digest = body_hash(text)
        if self._posts.has_recent_duplicate(
            organization_id, digest, since=self._clock() - DUPLICATE_WINDOW, exclude_id=exclude_id
        ):
            raise InvalidPostError("You already posted this. Say something new.")
        return digest

    # ── commands ─────────────────────────────────────────────────────────────
    def create_post(
        self, *, organization_id, actor, body: str, publish: bool = False, video_id=None
    ) -> CommunityPost:
        org = self._org_for_manage(organization_id, actor)
        text = _validate_text(body, limit=POST_BODY_MAX, max_links=POST_MAX_LINKS, what="post")
        digest = self._check_duplicate(org.id, text)
        if publish:
            self._cooldown.hit(
                f"community:post_cooldown:{actor.id}",
                POST_COOLDOWN_SECONDS,
                "You are posting too fast. Wait a few seconds.",
            )
        if video_id:
            from .showcase_repositories import VideoRepository

            video = VideoRepository().get(video_id)
            if video is None or video.organization_id != org.id or video.status != "published":
                raise InvalidPostError("Choose one of your published videos.")
        post = self._posts.create(
            organization_id=org.id,
            author_id=actor.id,
            body=text,
            body_hash=digest,
            video_id=video_id or None,
        )
        return self._publish(post) if publish else post

    def update_post(self, *, post_id, actor, body: str) -> CommunityPost:
        post = self._post_for_manage(post_id, actor)
        if post.status == PostStatus.HIDDEN:
            raise PostStateError("A post taken down by moderation cannot be edited.")
        text = _validate_text(body, limit=POST_BODY_MAX, max_links=POST_MAX_LINKS, what="post")
        digest = self._check_duplicate(post.organization_id, text, exclude_id=post.id)
        # No event: an edit never re-announces a post.
        self._posts.update(post.id, body=text, body_hash=digest)
        return self._posts.get(post.id) or post

    def publish_post(self, *, post_id, actor) -> CommunityPost:
        post = self._post_for_manage(post_id, actor)
        if post.status == PostStatus.PUBLISHED:
            return post  # idempotent
        if post.status == PostStatus.HIDDEN:
            raise PostStateError("A post taken down by moderation cannot be republished.")
        self._cooldown.hit(
            f"community:post_cooldown:{actor.id}",
            POST_COOLDOWN_SECONDS,
            "You are posting too fast. Wait a few seconds.",
        )
        return self._publish(post)

    def _publish(self, post: CommunityPost) -> CommunityPost:
        """Draft/archived -> published. The announcement event is written in the
        SAME transaction, and only the FIRST time (published_at unset), so an
        archive-and-republish never notifies the followers twice."""
        first_time = post.published_at is None
        now = self._clock()
        with UnitOfWork() as uow:
            self._posts.update(
                post.id,
                status=PostStatus.PUBLISHED,
                published_at=post.published_at or now,
            )
            if first_time:
                uow.publish(
                    events.COMMUNITY_POST_PUBLISHED,
                    {"post_id": str(post.id), "organization_id": str(post.organization_id)},
                    aggregate_id=str(post.id),
                )
        return self._posts.get(post.id) or post

    def archive_post(self, *, post_id, actor) -> None:
        post = self._post_for_manage(post_id, actor)
        if post.status == PostStatus.HIDDEN:
            raise PostStateError("A post taken down by moderation cannot be changed.")
        self._posts.update(post.id, status=PostStatus.ARCHIVED, is_pinned=False)

    def delete_post(self, *, post_id, actor) -> None:
        post = self._post_for_manage(post_id, actor)
        # Soft: the row survives for any open report; the public never sees it.
        self._posts.update(post.id, deleted_at=self._clock(), is_pinned=False)

    def set_pinned(self, *, post_id, actor, pinned: bool) -> CommunityPost:
        post = self._post_for_manage(post_id, actor)
        if pinned:
            if post.status != PostStatus.PUBLISHED:
                raise PostStateError("Only a published post can be pinned.")
            if not post.is_pinned and self._posts.count_pinned(post.organization_id) >= PINNED_MAX:
                raise PostStateError(f"You can pin at most {PINNED_MAX} posts. Unpin one first.")
        self._posts.update(post.id, is_pinned=pinned)
        return self._posts.get(post.id) or post

    def add_media(self, *, post_id, actor, upload: UploadedFile, alt_text: str) -> PostMedia:
        post = self._post_for_manage(post_id, actor)
        if post.status == PostStatus.HIDDEN:
            raise PostStateError("A post taken down by moderation cannot be changed.")
        alt = (alt_text or "").strip()
        if not alt:
            raise InvalidPostError("Describe the picture (alt text) so everyone can read it.")
        if len(alt) > ALT_TEXT_MAX:
            raise InvalidPostError(f"Keep the description under {ALT_TEXT_MAX} characters.")
        if self._posts.media_count(post.id) >= POST_MEDIA_MAX:
            raise InvalidPostError(f"A post can carry at most {POST_MEDIA_MAX} photographs.")
        from core.uploads import storage_path, validate_image

        content_type = validate_image(upload)
        path = storage_path(
            prefix="community-posts",
            owner_id=str(post.organization_id),
            filename=getattr(upload, "name", "") or "",
        )
        # External I/O BEFORE any row is written (CLAUDE.md performance rule 5).
        url = self._storage.upload(path=path, content=upload.read(), content_type=content_type)
        return self._posts.add_media(
            post_id=post.id,
            kind="image",
            url=url,
            thumbnail_url=url,
            alt_text=alt,
            position=self._posts.media_count(post.id),
        )

    def remove_media(self, *, media_id, actor) -> None:
        media = self._posts.get_media(media_id)
        if media is None or not can_manage_community(actor, media.post.organization):
            raise PostNotFoundError("No such photograph.")
        self._posts.delete_media(media.id)


class PostEngagementService:
    """The reader's side: like, comment, report."""

    def __init__(
        self,
        *,
        posts: CommunityPostRepository,
        follows: OrganizationFollowRepository,
        cache: CachePort,
        clock: Callable[[], dt.datetime] = timezone.now,
    ) -> None:
        self._posts = posts
        self._follows = follows
        self._cooldown = _Cooldown(cache)
        self._clock = clock

    def _public_post(self, post_id) -> CommunityPost:
        post = self._posts.get(post_id)
        if post is None or post.status != PostStatus.PUBLISHED:
            # Draft, hidden, archived, deleted and never-existed all answer alike.
            raise PostNotFoundError("No such post.")
        return post

    # ── likes ────────────────────────────────────────────────────────────────
    def like(self, *, post_id, user) -> dict[str, Any]:
        post = self._public_post(post_id)
        self._posts.like(post.id, user.id)
        return {"liked": True, "like_count": self._posts.like_count(post.id)}

    def unlike(self, *, post_id, user) -> dict[str, Any]:
        post = self._public_post(post_id)
        self._posts.unlike(post.id, user.id)
        return {"liked": False, "like_count": self._posts.like_count(post.id)}

    # ── comments ─────────────────────────────────────────────────────────────
    def comment(self, *, post_id, user, body: str) -> PostComment:
        post = self._public_post(post_id)
        text = _validate_text(
            body, limit=COMMENT_BODY_MAX, max_links=COMMENT_MAX_LINKS, what="comment"
        )
        if not can_manage_community(user, post.organization) and (
            self._follows.get_follow(user_id=user.id, organization_id=post.organization_id) is None
        ):
            raise MustFollowToCommentError("Follow this organiser to comment.")
        if self._posts.has_comment_body(
            post.id, user.id, text, since=self._clock() - dt.timedelta(hours=1)
        ):
            raise InvalidPostError("You already said that.")
        self._cooldown.hit(
            f"community:comment_cooldown:{user.id}",
            COMMENT_COOLDOWN_SECONDS,
            "You are commenting too fast. Wait a moment.",
        )
        return self._posts.create_comment(post_id=post.id, user_id=user.id, body=text)

    def delete_comment(self, *, comment_id, actor) -> None:
        comment = self._posts.get_comment(comment_id)
        if comment is None:
            raise CommentNotFoundError("No such comment.")
        allowed = str(comment.user_id) == str(actor.id) or can_manage_community(
            actor, comment.post.organization
        )
        if not allowed:
            # Indistinguishable from "does not exist" — no oracle for ids.
            raise CommentNotFoundError("No such comment.")
        self._posts.soft_delete_comment(comment.id)

    # ── reports ──────────────────────────────────────────────────────────────
    def report_post(self, *, post_id, user, reason: str, description: str) -> bool:
        post = self._public_post(post_id)
        if str(post.author_id) == str(user.id):
            raise InvalidPostError("You cannot report your own post.")
        if reason not in ReportReason.values:
            raise InvalidPostError("Choose a reason.")
        return self._posts.report_post(
            post_id=post.id,
            reporter_id=user.id,
            reason=reason,
            description=(description or "").strip()[:500],
        )

    def report_comment(self, *, comment_id, user, reason: str, description: str) -> bool:
        comment = self._posts.get_comment(comment_id)
        if (
            comment is None
            or comment.status != CommentStatus.VISIBLE
            or comment.post.status != PostStatus.PUBLISHED
        ):
            raise CommentNotFoundError("No such comment.")
        if str(comment.user_id) == str(user.id):
            raise InvalidPostError("You cannot report your own comment.")
        if reason not in ReportReason.values:
            raise InvalidPostError("Choose a reason.")
        return self._posts.report_comment(
            comment_id=comment.id,
            reporter_id=user.id,
            reason=reason,
            description=(description or "").strip()[:500],
        )


class PostModerationService:
    """Platform-staff moderation. The route is `IsAdminUser`; this re-checks
    anyway, because a permission that lives only in a decorator is one refactor
    from missing."""

    def __init__(self, *, posts: CommunityPostRepository) -> None:
        self._posts = posts

    @staticmethod
    def _staff(actor) -> None:
        if not getattr(actor, "is_staff", False):
            raise NotCommunityManagerError("Moderators only.")

    def resolve_post_report(self, *, report_id, actor, action: str) -> None:
        self._staff(actor)
        report = self._posts.get_post_report(report_id)
        if report is None:
            raise PostNotFoundError("No such report.")
        post = report.post
        if action == "hide":
            self._posts.update(post.id, status=PostStatus.HIDDEN, is_pinned=False)
            self._posts.resolve_post_reports(post.id, status=ReportStatus.ACTIONED, by_id=actor.id)
        elif action == "dismiss":
            self._posts.resolve_post_reports(post.id, status=ReportStatus.DISMISSED, by_id=actor.id)
        elif action == "restore":
            if post.status != PostStatus.HIDDEN:
                raise ConflictError("That post is not hidden.")
            self._posts.update(post.id, status=PostStatus.PUBLISHED)
        else:
            raise InvalidPostError("Unknown action.")
        record_audit(
            actor_id=str(actor.id),
            action=f"community.post_{action}",
            target_type="community_post",
            target_id=str(post.id),
            metadata={"report_id": str(report.id)},
        )

    def resolve_comment_report(self, *, report_id, actor, action: str) -> None:
        self._staff(actor)
        report = self._posts.get_comment_report(report_id)
        if report is None:
            raise CommentNotFoundError("No such report.")
        comment = report.comment
        if action == "hide":
            self._posts.set_comment_status(comment.id, CommentStatus.HIDDEN)
            self._posts.resolve_comment_reports(
                comment.id, status=ReportStatus.ACTIONED, by_id=actor.id
            )
        elif action == "dismiss":
            self._posts.resolve_comment_reports(
                comment.id, status=ReportStatus.DISMISSED, by_id=actor.id
            )
        elif action == "restore":
            self._posts.set_comment_status(comment.id, CommentStatus.VISIBLE)
        else:
            raise InvalidPostError("Unknown action.")
        record_audit(
            actor_id=str(actor.id),
            action=f"community.comment_{action}",
            target_type="post_comment",
            target_id=str(comment.id),
            metadata={"report_id": str(report.id)},
        )


def new_id() -> str:  # pragma: no cover - tiny helper kept for tests
    return str(uuid.uuid4())
