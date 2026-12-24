"""ORM access for organiser posts, likes, comments and reports (Phase 2).

The ONLY place with queries for these tables. Every public read goes through
`public_*` methods that bake the visibility rule in (published, not deleted;
visible comments), so a caller cannot forget it.
"""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import (
    Count,
    F,
    IntegerField,
    OuterRef,
    QuerySet,
    Subquery,
    Window,
)
from django.db.models.functions import RowNumber

from .models import (
    CommentReport,
    CommentStatus,
    CommunityPost,
    PostComment,
    PostLike,
    PostMedia,
    PostReport,
    PostStatus,
    ReportStatus,
)

_POST_FIELDS = (
    "id",
    "organization_id",
    "author_id",
    "author__full_name",
    "body",
    "status",
    "is_pinned",
    "published_at",
    "created_at",
    "updated_at",
    "video_id",
    "video__id",
    "video__title",
    "video__provider",
    "video__video_id",
    "video__embed_url",
    "video__watch_url",
    "video__thumbnail_url",
    "video__is_vertical",
    "video__status",
    "video__deleted_at",
)


def _count_subquery(model, fk: str, **flt) -> Subquery:
    return Subquery(
        model.objects.filter(**{fk: OuterRef("pk")}, **flt)
        .order_by()
        .values(fk)
        .annotate(c=Count("pk"))
        .values("c"),
        output_field=IntegerField(),
    )


class CommunityPostRepository:
    # ── reads ────────────────────────────────────────────────────────────────
    def _with_counts(self, qs: QuerySet[CommunityPost]) -> QuerySet[CommunityPost]:
        from django.db.models.functions import Coalesce

        return (
            qs.select_related("author", "video")
            .only(*_POST_FIELDS)
            .annotate(
                like_count=Coalesce(_count_subquery(PostLike, "post_id"), 0),
                comment_count=Coalesce(
                    _count_subquery(
                        PostComment,
                        "post_id",
                        status=CommentStatus.VISIBLE,
                        deleted_at__isnull=True,
                    ),
                    0,
                ),
            )
        )

    def public_feed(self, organization_id: uuid.UUID | str) -> QuerySet[CommunityPost]:
        """Published, un-pinned posts, newest first — the cursor-paginated feed."""
        return self._with_counts(
            CommunityPost.objects.filter(
                organization_id=organization_id,
                status=PostStatus.PUBLISHED,
                deleted_at__isnull=True,
                is_pinned=False,
            )
        ).order_by("-published_at", "-id")

    def public_pinned(self, organization_id: uuid.UUID | str) -> list[CommunityPost]:
        return list(
            self._with_counts(
                CommunityPost.objects.filter(
                    organization_id=organization_id,
                    status=PostStatus.PUBLISHED,
                    deleted_at__isnull=True,
                    is_pinned=True,
                )
            ).order_by("-published_at", "-id")[:PINNED_MAX]
        )

    def public_get(self, post_id: uuid.UUID | str) -> CommunityPost | None:
        return self._with_counts(
            CommunityPost.objects.filter(
                pk=post_id, status=PostStatus.PUBLISHED, deleted_at__isnull=True
            )
        ).first()

    def manage_list(
        self, organization_id: uuid.UUID | str, *, status: str | None = None
    ) -> QuerySet[CommunityPost]:
        qs = CommunityPost.objects.filter(organization_id=organization_id, deleted_at__isnull=True)
        if status:
            qs = qs.filter(status=status)
        return self._with_counts(qs).order_by("-created_at", "-id")

    def get(self, post_id: uuid.UUID | str) -> CommunityPost | None:
        """Any status, for the owner/moderation paths. Soft-deleted rows are
        NOT returned — a deleted post is gone to everyone but a database admin."""
        return (
            CommunityPost.objects.select_related("organization", "author")
            .filter(pk=post_id, deleted_at__isnull=True)
            .first()
        )

    def media_for(self, post_ids: list) -> dict[str, list[PostMedia]]:
        out: dict[str, list[PostMedia]] = {}
        if not post_ids:
            return out
        for m in PostMedia.objects.filter(post_id__in=post_ids).order_by("position", "created_at"):
            out.setdefault(str(m.post_id), []).append(m)
        return out

    def comment_previews(self, post_ids: list, per_post: int = 2) -> dict[str, list[PostComment]]:
        """The latest `per_post` visible comments for each post, in ONE query
        (a window function), so a page of twenty is not twenty-one statements."""
        out: dict[str, list[PostComment]] = {}
        if not post_ids:
            return out
        ranked = (
            PostComment.objects.filter(
                post_id__in=post_ids, status=CommentStatus.VISIBLE, deleted_at__isnull=True
            )
            .select_related("user")
            .only("id", "post_id", "body", "created_at", "user_id", "user__full_name")
            .annotate(
                rn=Window(
                    expression=RowNumber(),
                    partition_by=[F("post_id")],
                    order_by=[F("created_at").desc(), F("id").desc()],
                )
            )
        )
        rows = [c for c in ranked if c.rn <= per_post]
        for c in sorted(rows, key=lambda c: (c.created_at, c.id)):
            out.setdefault(str(c.post_id), []).append(c)
        return out

    def liked_post_ids(self, user_id, post_ids: list) -> list[str]:
        return [
            str(i)
            for i in PostLike.objects.filter(user_id=user_id, post_id__in=post_ids).values_list(
                "post_id", flat=True
            )
        ]

    def count_pinned(self, organization_id) -> int:
        return CommunityPost.objects.filter(
            organization_id=organization_id,
            is_pinned=True,
            status=PostStatus.PUBLISHED,
            deleted_at__isnull=True,
        ).count()

    def has_recent_duplicate(
        self, organization_id, body_hash: str, *, since: dt.datetime, exclude_id=None
    ) -> bool:
        qs = CommunityPost.objects.filter(
            organization_id=organization_id,
            body_hash=body_hash,
            created_at__gte=since,
            deleted_at__isnull=True,
        ).exclude(status=PostStatus.ARCHIVED)
        if exclude_id:
            qs = qs.exclude(pk=exclude_id)
        return qs.exists()

    def media_count(self, post_id) -> int:
        return PostMedia.objects.filter(post_id=post_id).count()

    # ── writes ───────────────────────────────────────────────────────────────
    def create(self, **fields: Any) -> CommunityPost:
        return CommunityPost.objects.create(**fields)

    def update(self, post_id, **fields: Any) -> None:
        CommunityPost.objects.filter(pk=post_id).update(
            updated_at=dt.datetime.now(dt.UTC), **fields
        )

    def add_media(self, **fields: Any) -> PostMedia:
        return PostMedia.objects.create(**fields)

    def get_media(self, media_id) -> PostMedia | None:
        return PostMedia.objects.select_related("post__organization").filter(pk=media_id).first()

    def delete_media(self, media_id) -> None:
        PostMedia.objects.filter(pk=media_id).delete()

    # ── likes ────────────────────────────────────────────────────────────────
    def like(self, post_id, user_id) -> bool:
        """Idempotent. Returns True if this call created the like. The unique
        constraint is the guard; an IntegrityError from a concurrent press is
        simply 'already liked'."""
        try:
            with transaction.atomic():
                _, created = PostLike.objects.get_or_create(post_id=post_id, user_id=user_id)
            return created
        except IntegrityError:
            return False

    def unlike(self, post_id, user_id) -> bool:
        deleted, _ = PostLike.objects.filter(post_id=post_id, user_id=user_id).delete()
        return bool(deleted)

    def like_count(self, post_id) -> int:
        return PostLike.objects.filter(post_id=post_id).count()

    # ── comments ─────────────────────────────────────────────────────────────
    def public_comments(self, post_id) -> QuerySet[PostComment]:
        return (
            PostComment.objects.filter(
                post_id=post_id, status=CommentStatus.VISIBLE, deleted_at__isnull=True
            )
            .select_related("user")
            .only("id", "post_id", "body", "created_at", "user_id", "user__full_name")
            .order_by("-created_at", "-id")
        )

    def comment_count(self, post_id) -> int:
        return PostComment.objects.filter(
            post_id=post_id, status=CommentStatus.VISIBLE, deleted_at__isnull=True
        ).count()

    def create_comment(self, **fields: Any) -> PostComment:
        return PostComment.objects.create(**fields)

    def get_comment(self, comment_id) -> PostComment | None:
        return (
            PostComment.objects.select_related("post__organization", "user")
            .filter(pk=comment_id, deleted_at__isnull=True)
            .first()
        )

    def has_comment_body(self, post_id, user_id, body: str, *, since: dt.datetime) -> bool:
        return PostComment.objects.filter(
            post_id=post_id,
            user_id=user_id,
            body=body,
            created_at__gte=since,
            deleted_at__isnull=True,
        ).exists()

    def soft_delete_comment(self, comment_id) -> None:
        PostComment.objects.filter(pk=comment_id).update(deleted_at=dt.datetime.now(dt.UTC))

    def set_comment_status(self, comment_id, status: str) -> None:
        PostComment.objects.filter(pk=comment_id).update(status=status)

    # ── reports ──────────────────────────────────────────────────────────────
    def report_post(self, *, post_id, reporter_id, reason, description) -> bool:
        """True if newly filed, False if this reporter already reported it."""
        try:
            with transaction.atomic():
                _, created = PostReport.objects.get_or_create(
                    post_id=post_id,
                    reporter_id=reporter_id,
                    defaults={"reason": reason, "description": description},
                )
            return created
        except IntegrityError:
            return False

    def report_comment(self, *, comment_id, reporter_id, reason, description) -> bool:
        try:
            with transaction.atomic():
                _, created = CommentReport.objects.get_or_create(
                    comment_id=comment_id,
                    reporter_id=reporter_id,
                    defaults={"reason": reason, "description": description},
                )
            return created
        except IntegrityError:
            return False

    def post_reports(self, status: str) -> QuerySet[PostReport]:
        return (
            PostReport.objects.filter(status=status)
            .select_related("post__organization", "reporter")
            .order_by("created_at", "id")
        )

    def comment_reports(self, status: str) -> QuerySet[CommentReport]:
        return (
            CommentReport.objects.filter(status=status)
            .select_related("comment__post__organization", "comment__user", "reporter")
            .order_by("created_at", "id")
        )

    def get_post_report(self, report_id) -> PostReport | None:
        return PostReport.objects.select_related("post").filter(pk=report_id).first()

    def get_comment_report(self, report_id) -> CommentReport | None:
        return CommentReport.objects.select_related("comment").filter(pk=report_id).first()

    def resolve_post_reports(self, post_id, *, status: str, by_id) -> None:
        PostReport.objects.filter(post_id=post_id, status=ReportStatus.OPEN).update(
            status=status, resolved_at=dt.datetime.now(dt.UTC), resolved_by_id=by_id
        )

    def resolve_comment_reports(self, comment_id, *, status: str, by_id) -> None:
        CommentReport.objects.filter(comment_id=comment_id, status=ReportStatus.OPEN).update(
            status=status, resolved_at=dt.datetime.now(dt.UTC), resolved_by_id=by_id
        )


PINNED_MAX = 3
