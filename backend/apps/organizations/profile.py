"""Validation for the public-profile fields an owner may edit."""

from __future__ import annotations

import datetime as dt
from urllib.parse import urlparse

from core.errors import InvalidInputError

from .socials import MAX_URL_LENGTH

#: Mirrors `events.EventCategory` values. Organizations must not import events
#: (dependencies point one way), so a test pins that the two stay equal.
CATEGORY_SLUGS = (
    "concerts",
    "comedy",
    "workshops",
    "sports",
    "festivals",
    "nightlife",
    "food-drink",
    "tech",
    "other",
)
MAX_CATEGORIES = 5


def normalise_categories(values: list[str]) -> list[str]:
    seen: list[str] = []
    for raw in values:
        v = (raw or "").strip().lower()
        if v not in CATEGORY_SLUGS:
            raise InvalidInputError(f"'{raw}' is not a category we recognise.")
        if v not in seen:
            seen.append(v)
    if len(seen) > MAX_CATEGORIES:
        raise InvalidInputError(f"Choose up to {MAX_CATEGORIES} categories.")
    return seen


def normalise_site_url(value: str, *, label: str, domains: tuple[str, ...] | None = None) -> str:
    """A plain https URL (optionally on one of `domains`), or "" when blank.

    Rendered as an `href` on a public page, so anything that is not https —
    `javascript:`, `data:`, a bare word — is refused.
    """
    text = (value or "").strip()
    if not text:
        return ""
    candidate = text if "://" in text else f"https://{text}"
    parsed = urlparse(candidate)
    host = (parsed.hostname or "").lower().removeprefix("www.").removeprefix("m.")
    if parsed.scheme != "https" or "." not in host:
        raise InvalidInputError(f"Enter a full https link for your {label}.")
    if domains is not None and host not in domains:
        raise InvalidInputError(f"Enter the link to your {label} page.")
    url = f"https://{host}{parsed.path}".rstrip("/")
    if len(url) > MAX_URL_LENGTH:
        raise InvalidInputError("That link is too long.")
    return url


def validate_year(year: int) -> None:
    if not 1900 <= year <= dt.date.today().year:
        raise InvalidInputError("Enter a year between 1900 and this year.")
