"""Read-only verification of the organiser profile URL scheme (Phase 1a).

For every active organisation it checks that:

1. the slug is consistent with the name (blank is fine ONLY when the name has
   nothing ASCII to slug — e.g. all-Devanagari);
2. the canonical ref `{slug}-{uuid}` round-trips through the same parser the
   frontend uses (the LAST 36 characters are the uuid; the slug is decoration);
3. with `--base-url`, BOTH `/organizers/{id}` (old) and `/organiser/{ref}`
   (new) return HTTP 200. Step 1a introduces NO redirect, so none is tested
   here; the 308 check belongs to step 1b and is a separate run.

It writes nothing. Exit code 1 if any check fails, so it can gate a deploy.

    manage.py verify_organiser_urls
    manage.py verify_organiser_urls --base-url https://curatix-live.vercel.app
"""

from __future__ import annotations

import urllib.error
import urllib.request
import uuid

from django.core.management.base import BaseCommand, CommandError

from apps.organizations.models import Organization
from apps.organizations.slugs import organization_slug


def build_ref(slug: str, organization_id: uuid.UUID) -> str:
    return f"{slug}-{organization_id}" if slug else str(organization_id)


def parse_ref(ref: str) -> uuid.UUID | None:
    """Mirror of `frontend/lib/community/ref.ts`: last 36 chars are the uuid."""
    tail = ref[-36:]
    try:
        value = uuid.UUID(tail)
    except ValueError:
        return None
    if len(ref) > 36 and ref[-37] != "-":
        return None
    return value


def _status(url: str) -> int:
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": "curatix-url-verify"})

    class _NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):  # a redirect is reported, never followed
            return None

    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=20) as resp:
            return resp.status
    except urllib.error.HTTPError as exc:
        return exc.code
    except Exception:
        return 0


class Command(BaseCommand):
    help = "Read-only check that every organisation has a valid /organiser/{slug}-{id} URL."

    def add_arguments(self, parser):
        parser.add_argument("--base-url", default="", help="Frontend origin to fetch both URLs.")
        parser.add_argument("--limit", type=int, default=0, help="Only the first N (0 = all).")

    def handle(self, *args, **opts):
        qs = Organization.objects.filter(deleted_at__isnull=True).order_by("created_at")
        if opts["limit"]:
            qs = qs[: opts["limit"]]
        base = opts["base_url"].rstrip("/")
        problems: list[str] = []
        total = 0
        for org in qs.only("id", "name", "slug"):
            total += 1
            expected = organization_slug(org.name)
            if org.slug != expected:
                problems.append(f"{org.id}: slug {org.slug!r} != expected {expected!r}")
            ref = build_ref(org.slug, org.id)
            if parse_ref(ref) != org.id:
                problems.append(f"{org.id}: ref {ref!r} does not round-trip")
            if base:
                for label, url in (
                    ("old", f"{base}/organizers/{org.id}"),
                    ("new", f"{base}/organiser/{ref}"),
                ):
                    code = _status(url)
                    self.stdout.write(f"{label:3} {code} {url}")
                    if code != 200:
                        problems.append(f"{org.id}: {label} URL {url} returned {code}")
        self.stdout.write(f"checked {total} organisation(s); {len(problems)} problem(s)")
        for p in problems:
            self.stderr.write(f"  FAIL {p}")
        if problems:
            raise CommandError("organiser URL verification failed")
