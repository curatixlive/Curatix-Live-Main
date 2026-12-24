"""ORM access for Phase 3: videos, team members, review responses and reports.

The ONLY place these models are queried (CLAUDE.md layering)."""

from __future__ import annotations

import datetime as dt
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Count, F, Max, QuerySet
from django.utils import timezone

from apps.reviews.models import EventReview, ReviewStatus

from .models import (
    OrganizerTeamMember,
    OrganizerVideo,
    ReportStatus,
    ReviewReport,
    ReviewResponse,
    TeamStatus,
    VideoStatus,
)


class VideoRepository:
    def public_list(self, organization_id) -> list[OrganizerVideo]:
        return list(
            OrganizerVideo.objects.filter(
                organization_id=organization_id,
                status=VideoStatus.PUBLISHED,
                deleted_at__isnull=True,
            )
            .select_related("event")
            .only(
                "id",
                "title",
                "description",
                "provider",
                "video_id",
                "embed_url",
                "watch_url",
                "thumbnail_url",
                "is_vertical",
                "category",
                "is_featured",
                "position",
                "created_at",
                "event__id",
                "event__title",
                "event__slug",
            )
            .order_by("-is_featured", "position", "-created_at")[:60]
        )

    def public_get(self, video_id) -> OrganizerVideo | None:
        return OrganizerVideo.objects.filter(
            pk=video_id, status=VideoStatus.PUBLISHED, deleted_at__isnull=True
        ).first()

    def manage_list(self, organization_id) -> QuerySet[OrganizerVideo]:
        return OrganizerVideo.objects.filter(
            organization_id=organization_id, deleted_at__isnull=True
        ).order_by("-is_featured", "position", "-created_at")

    def get(self, video_id) -> OrganizerVideo | None:
        return (
            OrganizerVideo.objects.select_related("organization")
            .filter(pk=video_id, deleted_at__isnull=True)
            .first()
        )

    def count(self, organization_id) -> int:
        return OrganizerVideo.objects.filter(
            organization_id=organization_id, deleted_at__isnull=True
        ).count()

    def next_position(self, organization_id) -> int:
        top = OrganizerVideo.objects.filter(
            organization_id=organization_id, deleted_at__isnull=True
        ).aggregate(m=Max("position"))["m"]
        return 0 if top is None else top + 1

    def event_belongs_to(self, event_id, organization_id) -> bool:
        from apps.events.models import Event

        return Event.objects.filter(
            pk=event_id, organization_id=organization_id, deleted_at__isnull=True
        ).exists()

    def create(self, **fields: Any) -> OrganizerVideo:
        return OrganizerVideo.objects.create(**fields)

    def update(self, video_id, **fields: Any) -> None:
        OrganizerVideo.objects.filter(pk=video_id).update(
            updated_at=dt.datetime.now(dt.UTC), **fields
        )

    def soft_delete(self, video_id) -> None:
        self.update(video_id, deleted_at=timezone.now(), is_featured=False)

    def featured_count(self, organization_id, *, exclude_id=None) -> int:
        qs = OrganizerVideo.objects.filter(
            organization_id=organization_id, is_featured=True, deleted_at__isnull=True
        )
        if exclude_id:
            qs = qs.exclude(pk=exclude_id)
        return qs.count()

    def set_positions(self, organization_id, ordered_ids: list[str]) -> int:
        n = 0
        with transaction.atomic():
            for i, vid in enumerate(ordered_ids):
                n += OrganizerVideo.objects.filter(
                    pk=vid, organization_id=organization_id, deleted_at__isnull=True
                ).update(position=i)
        return n


class TeamRepository:
    def public_list(self, organization_id) -> list[OrganizerTeamMember]:
        return list(
            OrganizerTeamMember.objects.filter(
                organization_id=organization_id,
                status=TeamStatus.APPROVED,
                deleted_at__isnull=True,
            )
            .only("id", "name", "role", "bio", "photo_url", "photo_alt", "position")
            .order_by("position", "created_at")
        )

    def manage_list(self, organization_id) -> QuerySet[OrganizerTeamMember]:
        return OrganizerTeamMember.objects.filter(
            organization_id=organization_id, deleted_at__isnull=True
        ).order_by("position", "created_at")

    def get(self, member_id) -> OrganizerTeamMember | None:
        return (
            OrganizerTeamMember.objects.select_related("organization")
            .filter(pk=member_id, deleted_at__isnull=True)
            .first()
        )

    def count(self, organization_id) -> int:
        return self.manage_list(organization_id).count()

    def create(self, **fields: Any) -> OrganizerTeamMember:
        return OrganizerTeamMember.objects.create(**fields)

    def update(self, member_id, **fields: Any) -> None:
        OrganizerTeamMember.objects.filter(pk=member_id).update(
            updated_at=dt.datetime.now(dt.UTC), **fields
        )

    def soft_delete(self, member_id) -> None:
        self.update(member_id, deleted_at=timezone.now())

    def queue(self, status: str) -> QuerySet[OrganizerTeamMember]:
        return (
            OrganizerTeamMember.objects.filter(status=status, deleted_at__isnull=True)
            .select_related("organization")
            .order_by("created_at", "id")
        )

    def set_positions(self, organization_id, ordered_ids: list[str]) -> int:
        n = 0
        with transaction.atomic():
            for i, mid in enumerate(ordered_ids):
                n += OrganizerTeamMember.objects.filter(
                    pk=mid, organization_id=organization_id, deleted_at__isnull=True
                ).update(position=i)
        return n


class ReviewResponseRepository:
    def review(self, review_id) -> EventReview | None:
        return (
            EventReview.objects.select_related("event__organization").filter(pk=review_id).first()
        )

    def published_review(self, review_id) -> EventReview | None:
        return (
            EventReview.objects.select_related("event__organization")
            .filter(pk=review_id, status=ReviewStatus.PUBLISHED)
            .first()
        )

    def responses_for(self, review_ids) -> dict[str, dict]:
        return {
            str(r.review_id): {"body": r.body, "created_at": r.created_at.isoformat()}
            for r in ReviewResponse.objects.filter(review_id__in=list(review_ids)).only(
                "review_id", "body", "created_at"
            )
        }

    def get_response(self, review_id) -> ReviewResponse | None:
        return ReviewResponse.objects.filter(review_id=review_id).first()

    def upsert_response(self, *, review_id, author_id, body: str) -> ReviewResponse:
        row, created = ReviewResponse.objects.get_or_create(
            review_id=review_id, defaults={"author_id": author_id, "body": body}
        )
        if not created:
            row.body = body
            row.author_id = author_id
            row.save(update_fields=["body", "author", "updated_at"])
        return row

    def delete_response(self, review_id) -> int:
        return ReviewResponse.objects.filter(review_id=review_id).delete()[0]

    def report(self, *, review_id, reporter_id, reason: str, description: str) -> bool:
        try:
            with transaction.atomic():
                _, created = ReviewReport.objects.get_or_create(
                    review_id=review_id,
                    reporter_id=reporter_id,
                    defaults={"reason": reason, "description": description},
                )
            return created
        except IntegrityError:
            return False

    def reports(self, status: str) -> QuerySet[ReviewReport]:
        return (
            ReviewReport.objects.filter(status=status)
            .select_related("review__event__organization", "reporter", "review__user")
            .order_by("created_at", "id")
        )

    def get_report(self, report_id) -> ReviewReport | None:
        return ReviewReport.objects.select_related("review").filter(pk=report_id).first()

    def resolve_reports(self, review_id, *, status: str, actor_id) -> int:
        return ReviewReport.objects.filter(review_id=review_id, status=ReportStatus.OPEN).update(
            status=status, resolved_at=timezone.now(), resolved_by_id=actor_id
        )

    def open_report_count(self) -> int:
        return ReviewReport.objects.filter(status=ReportStatus.OPEN).aggregate(n=Count("id"))["n"]


_ = F
