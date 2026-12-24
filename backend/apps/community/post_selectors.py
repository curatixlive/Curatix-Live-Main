"""Read models for organiser posts: explicit allow-lists, no model dumps.

A post card carries the author's FIRST NAME and nothing else about them — no
email, no id of a person who is not the organiser. Media, counts and a short
comment preview ride on the same page via three bounded queries (posts, media,
comment window) however many posts the page holds.
"""

from __future__ import annotations

from typing import Any

from .models import CommunityPost, PostComment, PostMedia
from .post_repositories import CommunityPostRepository


def _first_name(full_name: str) -> str:
    return (full_name or "").strip().split(" ")[0] or "Member"


def media_dict(m: PostMedia) -> dict[str, Any]:
    return {
        "id": str(m.id),
        "kind": m.kind,
        "url": m.url,
        "thumbnail_url": m.thumbnail_url or m.url,
        "alt_text": m.alt_text,
        "position": m.position,
    }


def video_dict(v) -> dict[str, Any]:
    return {
        "id": str(v.id),
        "title": v.title,
        "provider": v.provider,
        "embed_url": v.embed_url,
        "watch_url": v.watch_url,
        "thumbnail_url": v.thumbnail_url,
        "is_vertical": v.is_vertical,
    }


def _post_video(p: CommunityPost) -> dict[str, Any] | None:
    """The referenced video, or None when it was unpublished or removed since —
    the post stays, the player does not (never an embed for a withdrawn video)."""
    v = p.video
    if v is None or v.deleted_at is not None or v.status != "published":
        return None
    return video_dict(v)


def comment_dict(c: PostComment, *, organizer_id: str | None = None) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "body": c.body,
        "created_at": c.created_at.isoformat(),
        "author": _first_name(c.user.full_name),
        "is_organizer": bool(organizer_id) and str(c.user_id) == str(organizer_id),
    }


def post_cards(
    posts: list[CommunityPost],
    *,
    repo: CommunityPostRepository | None = None,
    organizer_owner_id: str | None = None,
    include_status: bool = False,
) -> list[dict[str, Any]]:
    repo = repo or CommunityPostRepository()
    ids = [p.id for p in posts]
    media = repo.media_for(ids)
    previews = repo.comment_previews(ids)
    out = []
    for p in posts:
        card: dict[str, Any] = {
            "id": str(p.id),
            "organization_id": str(p.organization_id),
            "body": p.body,
            "author": _first_name(p.author.full_name),
            # Who is speaking: the organisation's owner, or somebody they
            # delegated the page to. Never blank, so a post is never anonymous.
            "author_role": (
                "manager"
                if organizer_owner_id is not None and str(p.author_id) != str(organizer_owner_id)
                else "organiser"
            ),
            "is_pinned": p.is_pinned,
            "published_at": p.published_at.isoformat() if p.published_at else None,
            "like_count": getattr(p, "like_count", 0),
            "comment_count": getattr(p, "comment_count", 0),
            "media": [media_dict(m) for m in media.get(str(p.id), [])],
            "video": _post_video(p),
            "comment_preview": [
                comment_dict(c, organizer_id=organizer_owner_id)
                for c in previews.get(str(p.id), [])
            ],
        }
        if include_status:
            card["status"] = p.status
            card["created_at"] = p.created_at.isoformat()
            card["updated_at"] = p.updated_at.isoformat()
        out.append(card)
    return out
