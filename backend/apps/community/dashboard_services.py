"""Phase 4 write side: who may run the page, and which events it pins."""

from __future__ import annotations

from typing import Any

from django.db import transaction

from apps.accounts.repositories import UserRepository
from apps.events.repositories import EventRepository
from apps.organizations.exceptions import OrganizationNotFoundError
from apps.organizations.repositories import OrganizationRepository
from core.audit import record_audit
from core.errors import DomainError
from core.ports.cache_port import CachePort

from .dashboard_repositories import FeaturedRepository, ManagerRepository
from .exceptions import (
    InvalidFeaturedEventsError,
    InvalidManagerError,
    ManagerAlreadyExistsError,
    ManagerNotFoundError,
    ManagerUserNotFoundError,
    NotCommunityManagerError,
    NotCommunityOwnerError,
)
from .models import FEATURED_EVENTS_MAX
from .permissions import can_delegate, can_manage_community
from .selectors import EVENTS_PER_SECTION, community_cache_key


def _org(orgs: OrganizationRepository, organization_id):
    org = orgs.get_active_by_id(organization_id)
    if org is None:
        raise OrganizationNotFoundError(str(organization_id))
    return org


class ManagerService:
    def __init__(
        self,
        *,
        managers: ManagerRepository,
        users: UserRepository,
        organizations: OrganizationRepository,
    ) -> None:
        self._managers = managers
        self._users = users
        self._orgs = organizations

    def _owner_only(self, actor, org) -> None:
        if not can_delegate(actor, org):
            raise NotCommunityOwnerError("Only the owner can change who manages this page.")

    def list_managers(self, *, actor, organization_id) -> list[dict[str, Any]]:
        org = _org(self._orgs, organization_id)
        self._owner_only(actor, org)
        return [
            {
                "id": str(m.id),
                "name": m.user.full_name,
                "email": m.user.email,
                "granted_by": m.granted_by.full_name or m.granted_by.email,
                "granted_at": m.created_at.isoformat(),
            }
            for m in self._managers.active_for_org(org.id)
        ]

    def grant(self, *, actor, organization_id, email: str) -> dict[str, Any]:
        org = _org(self._orgs, organization_id)
        self._owner_only(actor, org)
        user = self._users.get_by_email((email or "").strip())
        if user is None:
            raise ManagerUserNotFoundError(
                "No Curatix account uses that email. Ask them to sign up first."
            )
        if str(user.id) == str(org.owner_id):
            raise InvalidManagerError("The owner already has full access.")
        if not user.is_active:
            raise InvalidManagerError("That account is not active.")
        if self._managers.is_active_manager(user.id, org.id):
            raise ManagerAlreadyExistsError("They already help manage this page.")
        with transaction.atomic():
            row = self._managers.create(
                organization_id=org.id, user_id=user.id, granted_by_id=actor.id
            )
            record_audit(
                actor_id=str(actor.id),
                action="community.manager_granted",
                target_type="organization",
                target_id=str(org.id),
                metadata={"manager_user_id": str(user.id), "grant_id": str(row.id)},
            )
        return {"id": str(row.id), "name": user.full_name, "email": user.email}

    def revoke(self, *, actor, manager_id) -> None:
        row = self._managers.get(manager_id)
        if row is None or row.revoked_at is not None:
            raise ManagerNotFoundError("That grant does not exist.")
        self._owner_only(actor, row.organization)
        with transaction.atomic():
            self._managers.revoke(row.id, by_id=actor.id)
            record_audit(
                actor_id=str(actor.id),
                action="community.manager_revoked",
                target_type="organization",
                target_id=str(row.organization_id),
                metadata={"manager_user_id": str(row.user_id), "grant_id": str(row.id)},
            )

    def managed_by(self, user) -> list[dict[str, Any]]:
        return [
            {"id": str(o.id), "name": o.name, "slug": o.slug, "logo_url": o.logo_url}
            for o in self._managers.organizations_managed_by(user.id)
        ]


class FeaturedService:
    def __init__(
        self,
        *,
        featured: FeaturedRepository,
        events: EventRepository,
        organizations: OrganizationRepository,
        cache: CachePort,
    ) -> None:
        self._featured = featured
        self._events = events
        self._orgs = organizations
        self._cache = cache

    def _candidates(self, org_id):
        from django.utils import timezone

        return list(
            self._events.list_public_for_organization(
                org_id, now=timezone.now(), upcoming=True, limit=EVENTS_PER_SECTION
            )
        )

    def list_for_manager(self, *, actor, organization_id) -> list[dict[str, Any]]:
        org = _org(self._orgs, organization_id)
        if not can_manage_community(actor, org):
            raise NotCommunityManagerError("You cannot manage this organiser's community.")
        pinned = self._featured.ordered_ids(org.id)
        out = []
        for e in self._candidates(org.id):
            eid = str(e.id)
            out.append(
                {
                    "id": eid,
                    "title": e.title,
                    "slug": getattr(e, "slug", ""),
                    "starts_at": e.starts_at.isoformat(),
                    "is_featured": eid in pinned,
                    "position": pinned.index(eid) if eid in pinned else None,
                }
            )
        out.sort(key=lambda r: (r["position"] is None, r["position"] or 0))
        return out

    def set_featured(self, *, actor, organization_id, event_ids: list[str]) -> list[str]:
        org = _org(self._orgs, organization_id)
        if not can_manage_community(actor, org):
            raise NotCommunityManagerError("You cannot manage this organiser's community.")
        ordered: list[str] = []
        for eid in event_ids:
            if str(eid) not in ordered:
                ordered.append(str(eid))
        if len(ordered) > FEATURED_EVENTS_MAX:
            raise InvalidFeaturedEventsError(f"You can feature up to {FEATURED_EVENTS_MAX} events.")
        allowed = {str(e.id) for e in self._candidates(org.id)}
        if any(e not in allowed for e in ordered):
            raise InvalidFeaturedEventsError(
                "Only your own upcoming, public events can be featured."
            )
        with transaction.atomic():
            self._featured.replace(org.id, ordered, actor_id=actor.id)
            record_audit(
                actor_id=str(actor.id),
                action="community.featured_events_set",
                target_type="organization",
                target_id=str(org.id),
                metadata={"event_ids": ordered},
            )
            # After commit: a reader refilling the cache earlier would store the
            # pre-write page for another minute.
            transaction.on_commit(lambda: self._cache.delete(community_cache_key(org.id)))
        return ordered


__all__ = ["DomainError", "FeaturedService", "ManagerService"]
