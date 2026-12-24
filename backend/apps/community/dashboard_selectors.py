"""Read-only dashboard figures: analytics and the profile's completeness.

Two rules govern every number here, both inherited from the rest of the
platform: **NULL IS NOT ZERO** (nothing recorded is "unavailable", never 0) and
**nothing is back-dated** (the series begins on the first day a counter row
exists, and days before it are absent rather than zero-filled)."""

from __future__ import annotations

import datetime as dt
from typing import Any

from django.utils import timezone

from apps.events.engagement import PLATFORM_TZ

from .dashboard_repositories import DashboardRepository

ALLOWED_RANGES = (7, 30, 90)
DEFAULT_RANGE = 30

#: Counters the beacon pipeline does not write yet. Named in the payload so the
#: screen can say so instead of drawing a flat zero line.
UNAVAILABLE = {
    "post_views": "Post views are not measured yet — only profile visits and video plays are.",
}


def _today() -> dt.date:
    return timezone.now().astimezone(PLATFORM_TZ).date()


def get_analytics(
    organization_id, *, days: int = DEFAULT_RANGE, repo: DashboardRepository | None = None
) -> dict[str, Any]:
    repo = repo or DashboardRepository()
    days = days if days in ALLOWED_RANGES else DEFAULT_RANGE
    today = _today()
    window_start = today - dt.timedelta(days=days - 1)
    since_dt = timezone.now() - dt.timedelta(days=days)

    first = repo.first_recorded_day(organization_id)
    activity = repo.activity_since(organization_id, since_dt)

    series: list[dict[str, Any]] = []
    totals: dict[str, int | None] = {"profile_visits": None, "video_plays": None}
    if first is not None:
        # Dense from the later of (window start, first recorded day): quiet days
        # AFTER recording began are real zeros; days before it are unknown.
        start = max(window_start, first)
        rows = repo.days_since(organization_id, start)
        visits = plays = 0
        day = start
        while day <= today:
            r = rows.get(day, {})
            v, p = int(r.get("profile_visits", 0)), int(r.get("video_plays", 0))
            visits += v
            plays += p
            series.append({"date": day.isoformat(), "profile_visits": v, "video_plays": p})
            day += dt.timedelta(days=1)
        totals = {"profile_visits": visits, "video_plays": plays}

    covers_full_window = first is not None and first <= window_start
    return {
        "range_days": days,
        "window_start": window_start.isoformat(),
        "window_end": today.isoformat(),
        # "Recorded since" is the first day a counter row exists, which is when
        # the first visit arrived — an honest lower bound, not a launch date.
        "recorded_since": first.isoformat() if first else None,
        "covers_full_window": covers_full_window,
        "estimated": {
            "profile_visits": totals["profile_visits"],
            "video_plays": totals["video_plays"],
            "series": series,
            "note": (
                "Visits and plays are reported by visitors' browsers and are estimates: "
                "repeat and automated traffic are filtered, not eliminated."
            ),
        },
        "exact": activity,
        "unavailable": UNAVAILABLE,
    }


# The checklist. Each item is a real, checkable fact about the page; the
# percentage is simply done/total, never weighted by a guess about value.
def get_completeness(org, *, repo: DashboardRepository | None = None) -> dict[str, Any]:
    repo = repo or DashboardRepository()
    counts = repo.content_counts(org.id)
    has_link = bool(
        org.website_url or org.facebook_url or org.instagram_url or org.youtube_url or org.x_url
    )
    items = [
        ("logo", "Add a logo", bool(org.logo_url), "profile"),
        ("cover", "Add a banner image", bool(org.cover_url), "profile"),
        ("tagline", "Write a one-line tagline", bool(org.tagline), "profile"),
        ("bio", "Tell your story in the about text", bool((org.bio or "").strip()), "profile"),
        ("city", "Set your home city", bool(org.city), "profile"),
        ("categories", "Pick at least one category", bool(org.categories), "profile"),
        ("links", "Link your website or a social profile", has_link, "profile"),
        ("post", "Publish your first post", counts["posts"] > 0, "posts"),
        ("video", "Add a video", counts["videos"] > 0, "videos"),
        ("team", "Introduce an approved team member", counts["team"] > 0, "team"),
    ]
    done = sum(1 for _, _, ok, _ in items if ok)
    return {
        "percent": round(done * 100 / len(items)),
        "done": done,
        "total": len(items),
        "items": [{"id": i, "label": label, "done": ok, "section": s} for i, label, ok, s in items],
    }
