"""Who may speak for an organisation's community.

ONE function, so the rule cannot drift between the post endpoints, the
dashboard and the delegation layer.

- the OWNER and platform STAFF, always;
- a **community manager** the owner explicitly granted (`CommunityManager`),
  while the grant has not been revoked.

A manager can do what this function gates — posts, videos, team entries, review
replies, the page's profile and pinned events — and nothing else: no payments,
payouts, refunds, bookings or settings, and no say over who else is a manager
(`can_delegate`, below, is owner/staff only).
"""

from __future__ import annotations


def _authenticated(user) -> bool:
    return user is not None and bool(getattr(user, "is_authenticated", False))


def can_delegate(user, organization) -> bool:
    """Grant or revoke managers. Owner and staff only — a manager cannot add
    another manager, or the owner would never know who had access."""
    if not _authenticated(user):
        return False
    if getattr(user, "is_staff", False):
        return True
    return str(organization.owner_id) == str(user.id)


def can_manage_community(user, organization) -> bool:
    if can_delegate(user, organization):
        return True
    if not _authenticated(user):
        return False
    from .dashboard_repositories import ManagerRepository

    return ManagerRepository().is_active_manager(user.id, organization.id)
