"""Human-readable URL text for an organiser profile.

A profile's public URL is `/organiser/{slug}-{uuid}`. The slug is DECORATION and
the UUID is the identity, exactly as for events (see `events/slugs.py`):

- **Slugs are never assumed unique.** Two "Groove Collective" organisations get
  the same slug and stay distinguishable by the uuid. No unique index, no
  collision loop, no slug-history table.
- **A rename never breaks a link.** The old URL carries the same uuid, so it
  keeps resolving; only the canonical form changes.

PURE on purpose — no models, no settings — so the data migration can carry a
frozen copy and tests need no database.
"""

from __future__ import annotations

from django.utils.text import slugify

MAX_SLUG_LENGTH = 80


def organization_slug(name: str) -> str:
    """ASCII slug for an organiser name, or "" when nothing slugs (e.g. an
    all-Devanagari name). An empty slug is valid: the URL is then `/{uuid}`."""
    slug = slugify(name or "", allow_unicode=False)
    if len(slug) <= MAX_SLUG_LENGTH:
        return slug
    cut = slug[:MAX_SLUG_LENGTH]
    if "-" in cut:
        cut = cut.rsplit("-", 1)[0]
    return cut.strip("-")
