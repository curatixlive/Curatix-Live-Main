"""ORM access for the forum."""

from __future__ import annotations

import uuid
from typing import Any

from django.db.models import Count, Q, QuerySet

from core.base_repository import BaseRepository

from .models import ForumPost


class ForumRepository(BaseRepository[ForumPost]):
    model = ForumPost

    def top_level(self, organization_id: uuid.UUID | str) -> QuerySet[ForumPost]:
        """Visible top-level posts, newest first, with their visible reply count.

        `author__full_name` and the owner id ride on the same query so a page of
        twenty is ONE statement, not twenty-one.
        """
        return (
            ForumPost.objects.filter(
                organization_id=organization_id, parent__isnull=True, is_hidden=False
            )
            .select_related("author", "organization")
            .only(
                "id",
                "body",
                "created_at",
                "author_id",
                "author__full_name",
                "organization__owner_id",
            )
            .annotate(reply_count=Count("replies", filter=Q(replies__is_hidden=False)))
            .order_by("-created_at", "-id")
        )

    def replies(self, parent_id: uuid.UUID | str, limit: int = 100) -> list[ForumPost]:
        return list(
            ForumPost.objects.filter(parent__id=parent_id, is_hidden=False)
            .select_related("author", "organization")
            .only(
                "id",
                "body",
                "created_at",
                "author_id",
                "author__full_name",
                "organization__owner_id",
            )
            .order_by("created_at", "id")[:limit]
        )

    def get(self, post_id: uuid.UUID | str) -> ForumPost | None:
        return ForumPost.objects.select_related("organization").filter(pk=post_id).first()

    def create(self, **fields: Any) -> ForumPost:
        return ForumPost.objects.create(**fields)

    def hide(self, post_id: uuid.UUID | str) -> int:
        return ForumPost.objects.filter(pk=post_id).update(is_hidden=True)

    def post_ids_by_author(
        self, organization_id: uuid.UUID | str, author_id: uuid.UUID | str, limit: int = 200
    ) -> list[str]:
        return [
            str(i)
            for i in ForumPost.objects.filter(
                organization_id=organization_id, author__id=author_id, is_hidden=False
            )
            .order_by("-created_at")
            .values_list("id", flat=True)[:limit]
        ]


class ProfileEngagementRepository:
    """The daily profile counters. See `OrganizerProfileDay`."""

    def exists_public(self, organization_id: uuid.UUID | str) -> bool:
        """An active organisation a visitor could have seen — an unknown or
        deleted id is dropped by the caller rather than reaching the INSERT,
        where the foreign key would refuse it."""
        from apps.organizations.models import Organization

        return Organization.objects.filter(pk=organization_id, deleted_at__isnull=True).exists()

    def add_video_play(self, organization_id: uuid.UUID | str, day) -> None:
        """Same single-statement counter as `add_visit`, on `video_plays`."""
        from django.db import connection

        from .models import OrganizerProfileDay

        table = OrganizerProfileDay._meta.db_table
        with connection.cursor() as cur:
            cur.execute(
                f"INSERT INTO {table} "
                "(id, organization_id, date, profile_visits, post_views, video_plays) "
                "VALUES (%s, %s, %s, 0, 0, 1) "
                "ON CONFLICT (organization_id, date) "
                f"DO UPDATE SET video_plays = {table}.video_plays + 1",
                [str(uuid.uuid4()), str(organization_id), day],
            )

    def add_visit(self, organization_id: uuid.UUID | str, day) -> None:
        """ONE `INSERT ... ON CONFLICT DO UPDATE` that ADDS to the counter.

        Raw SQL for the same reason as `EventEngagementRepository.add`: the ORM
        can only overwrite on conflict, and a counter has to add, or racing
        beacons lose increments. Every value is a bound parameter.
        """
        from django.db import connection

        from .models import OrganizerProfileDay

        table = OrganizerProfileDay._meta.db_table
        with connection.cursor() as cur:
            cur.execute(
                f"INSERT INTO {table} "
                "(id, organization_id, date, profile_visits, post_views, video_plays) "
                "VALUES (%s, %s, %s, 1, 0, 0) "
                "ON CONFLICT (organization_id, date) "
                f"DO UPDATE SET profile_visits = {table}.profile_visits + 1",
                [str(uuid.uuid4()), str(organization_id), day],
            )
