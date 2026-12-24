"""How often an organiser's profile is VISITED — the write side.

Same design as `apps/events/engagement.py` (read its docstring for the why):
the browser reports it, the server applies its own floor, nothing personal is
kept. Three layers of duplicate suppression, because any one can be bypassed:

1. **Client:** once per organisation per tab per half hour (and React Strict
   Mode's double effect sends one call — see `components/analytics/`).
2. **Server, per beacon:** the client sends a per-visit `beacon_id`; it is
   accepted once through a short-TTL `CachePort.add` (set-if-absent) key, so a
   RETRIED or replayed request counts once. If the cache is down the beacon is
   still counted — fail OPEN, these figures are indicative and a missed cache
   must not lose a real visit.
3. **Throttle + bot screen:** `AnonWriteThrottle` per IP; machines (crawlers,
   link unfurlers, headless test runs) are answered 204 and count as nothing.

NEVER stored: user, IP, user agent, session. The `beacon_id` lives only in the
cache for the dedupe window and is never written to the database.
"""

from __future__ import annotations

import datetime as dt
import uuid
from collections.abc import Callable

from django.utils import timezone

from apps.events.engagement import PLATFORM_TZ, is_automated  # noqa: F401  (shared screen)
from core.ports.cache_port import CachePort

from .repositories import ProfileEngagementRepository

#: Window in which one beacon id counts once. Matches the client's half hour.
BEACON_DEDUPE_SECONDS = 30 * 60


def beacon_key(
    organization_id: uuid.UUID | str, beacon_id: uuid.UUID | str, kind: str = "visit"
) -> str:
    # `visit` keeps the Phase 1 key shape so in-flight beacons dedupe across a deploy.
    suffix = "" if kind == "visit" else f":{kind}"
    return f"community:beacon:{organization_id}:{beacon_id}{suffix}"


class ProfileEngagementService:
    def __init__(
        self,
        *,
        engagement: ProfileEngagementRepository,
        cache: CachePort,
        clock: Callable[[], dt.datetime] = timezone.now,
    ) -> None:
        self._engagement = engagement
        self._cache = cache
        self._clock = clock

    def record_video_play(
        self, *, organization_id: uuid.UUID | str, beacon_id: uuid.UUID | str
    ) -> bool:
        """Count one deliberate play. Same dedupe, same privacy, same fail-open
        as a visit; a replayed beacon id counts once."""
        return self._record(organization_id, beacon_id, "video_play")

    def record_visit(self, *, organization_id: uuid.UUID | str, beacon_id: uuid.UUID | str) -> bool:
        return self._record(organization_id, beacon_id, "visit")

    def _record(self, organization_id, beacon_id, kind: str) -> bool:
        """Count one visit. Returns whether it was counted.

        An unknown organisation or an already-seen `beacon_id` is a quiet
        False — the endpoint answers 204 either way, so the response is never
        an oracle for which ids are real or which beacons were replayed.
        """
        try:
            fresh = self._cache.add(
                beacon_key(organization_id, beacon_id, kind),
                1,
                timeout_seconds=BEACON_DEDUPE_SECONDS,
            )
        except Exception:  # fail open: a cache outage must not lose a real visit
            fresh = True
        if not fresh:
            return False
        if not self._engagement.exists_public(organization_id):
            return False
        day = self._clock().astimezone(PLATFORM_TZ).date()
        if kind == "video_play":
            self._engagement.add_video_play(organization_id, day)
        else:
            self._engagement.add_visit(organization_id, day)
        return True
