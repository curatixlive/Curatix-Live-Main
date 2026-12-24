"""Who may speak for an organisation's community.

ONE function, so the rule cannot drift between the post endpoints, the
dashboard and (Phase 4) the delegation layer. Today: the owner and platform
staff. Phase 4 adds delegated co-hosts through this same seam.
"""

from __future__ import annotations


def can_manage_community(user, organization) -> bool:
    if user is None or not getattr(user, "is_authenticated", False):
        return False
    if getattr(user, "is_staff", False):
        return True
    return str(organization.owner_id) == str(user.id)
