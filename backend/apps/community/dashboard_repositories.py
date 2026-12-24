"""ORM access for Phase 4: managers, pinned events and the dashboard's counts.

The ONLY place these are queried (CLAUDE.md layering)."""

from __future__ import annotations

import datetime as dt
import uuid
from typing import Any

from django.db import transaction
from django.db.models import Count, Min
from django.utils import timezone

from apps.organizations.models import Organization, OrganizationFollow
from apps.reviews.models import EventReview, ReviewStatus

from .models import (
    CommunityManager,
    CommunityPost,
    FeaturedEvent,
    OrganizerProfileDay,
    OrganizerTeamMember,
    OrganizerVideo,
    PostComment,
    PostLike,
    PostStatus,
    TeamStatus,
    VideoStatus,
)


class ManagerRepository:
    def is_active_manager(self, user_id, organization_id) -> bool:
        return CommunityManager.objects.filter(
            user_id=user_id, organization_id=organization_id, revoked_at__isnull=True
        ).exists()

    def active_for_org(self, organization_id) -> list[CommunityManager]:
        return list(
            CommunityManager.objects.filter(
                organization_id=organization_id, revoked_at__isnull=True
            )
            .select_related("user", "granted_by")
            .order_by("-created_at", "-id")
        )

    def get(self, manager_id) -> CommunityManager | None:
        return (
            CommunityManager.objects.filter(pk=manager_id)
            .select_related("user", "organization")
            .first()
        )

    def create(self, *, organization_id, user_id, granted_by_id) -> CommunityManager:
        return CommunityManager.objects.create(
            organization_id=organization_id, user_id=user_id, granted_by_id=granted_by_id
        )

    def revoke(self, manager_id, *, by_id) -> int:
        return CommunityManager.objects.filter(pk=manager_id, revoked_at__isnull=True).update(
            revoked_at=timezone.now(), revoked_by_id=by_id
        )

    def organizations_managed_by(self, user_id) -> list[Organization]:
        return list(
            Organization.objects.filter(
                community_managers__user_id=user_id,
                community_managers__revoked_at__isnull=True,
                deleted_at__isnull=True,
            )
            .only("id", "name", "slug", "logo_url")
            .order_by("name")
        )


class FeaturedRepository:
    def ordered_ids(self, organization_id) -> list[str]:
        return [
            str(i)
            for i in FeaturedEvent.objects.filter(organization_id=organization_id)
            .order_by("position", "created_at")
            .values_list("event_id", flat=True)
        ]

    def replace(self, organization_id, event_ids: list[str], *, actor_id) -> None:
        with transaction.atomic():
            FeaturedEvent.objects.filter(organization_id=organization_id).delete()
            FeaturedEvent.objects.bulk_create(
                [
                    FeaturedEvent(
                        organization_id=organization_id,
                        event_id=eid,
                        position=i,
                        created_by_id=actor_id,
                    )
                    for i, eid in enumerate(event_ids)
                ]
            )


class DashboardRepository:
    """Counts and the daily counters for one organisation, in a handful of
    aggregate statements — never a loop of queries."""

    def first_recorded_day(self, organization_id) -> dt.date | None:
        return OrganizerProfileDay.objects.filter(organization_id=organization_id).aggregate(
            d=Min("date")
        )["d"]

    def days_since(self, organization_id, since: dt.date) -> dict[dt.date, dict[str, int]]:
        return {
            r["date"]: r
            for r in OrganizerProfileDay.objects.filter(
                organization_id=organization_id, date__gte=since
            ).values("date", "profile_visits", "post_views", "video_plays")
        }

    def activity_since(self, organization_id, since: dt.datetime) -> dict[str, int]:
        followers = OrganizationFollow.objects.filter(organization_id=organization_id)
        posts = CommunityPost.objects.filter(
            organization_id=organization_id, deleted_at__isnull=True
        )
        return {
            "followers_total": followers.count(),
            "followers_gained": followers.filter(created_at__gte=since).count(),
            "posts_published": posts.filter(
                status=PostStatus.PUBLISHED, published_at__gte=since
            ).count(),
            "likes_received": PostLike.objects.filter(
                post__organization_id=organization_id,
                post__status=PostStatus.PUBLISHED,
                post__deleted_at__isnull=True,
                created_at__gte=since,
            ).count(),
            "comments_received": PostComment.objects.filter(
                post__organization_id=organization_id,
                deleted_at__isnull=True,
                status="visible",
                created_at__gte=since,
            ).count(),
            "reviews_received": EventReview.objects.filter(
                event__organization_id=organization_id,
                status=ReviewStatus.PUBLISHED,
                created_at__gte=since,
            ).count(),
        }

    def content_counts(self, organization_id) -> dict[str, Any]:
        org = Organization.objects.filter(pk=organization_id)
        posts = CommunityPost.objects.filter(
            organization_id=organization_id,
            status=PostStatus.PUBLISHED,
            deleted_at__isnull=True,
        ).aggregate(n=Count("id"))["n"]
        videos = OrganizerVideo.objects.filter(
            organization_id=organization_id,
            status=VideoStatus.PUBLISHED,
            deleted_at__isnull=True,
        ).count()
        team = OrganizerTeamMember.objects.filter(
            organization_id=organization_id, status=TeamStatus.APPROVED, deleted_at__isnull=True
        ).count()
        return {"posts": posts, "videos": videos, "team": team, "exists": org.exists()}


def new_id() -> str:
    return str(uuid.uuid4())
