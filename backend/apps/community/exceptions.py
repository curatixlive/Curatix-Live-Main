from __future__ import annotations

from core.errors import (
    ConflictError,
    DomainError,
    InvalidInputError,
    NotFoundError,
    PermissionDeniedError,
)


class ForumPostNotFoundError(NotFoundError):
    """No such post."""

    code = "forum_post_not_found"


class MustFollowToPostError(PermissionDeniedError):
    """Follow this organiser to join the discussion."""

    code = "follow_to_post"


class InvalidForumPostError(InvalidInputError):
    """That post cannot be saved."""

    code = "invalid_forum_post"


class NotYourPostError(PermissionDeniedError):
    """Only the author or the organiser can remove a post."""

    code = "not_your_post"


# ── Phase 2: organiser posts ────────────────────────────────────────────────


class PostNotFoundError(NotFoundError):
    """No such post — also what a draft, hidden or deleted one looks like to the public."""

    code = "post_not_found"


class CommentNotFoundError(NotFoundError):
    code = "comment_not_found"


class NotCommunityManagerError(PermissionDeniedError):
    """Only the organiser (or somebody they authorised) can publish here."""

    code = "not_community_manager"


class InvalidPostError(InvalidInputError):
    code = "invalid_post"


class PostStateError(ConflictError):
    """That transition is not available from the post's current state."""

    code = "post_state_conflict"


class MustFollowToCommentError(PermissionDeniedError):
    code = "follow_to_comment"


class RateLimitedError(DomainError):
    """Slow down. 429, with the wait in `details`."""

    status_code = 429
    code = "slow_down"


# ── Phase 3: videos, review responses, team ─────────────────────────────────


class VideoNotFoundError(NotFoundError):
    code = "video_not_found"


class InvalidVideoError(InvalidInputError):
    code = "invalid_video"


class TeamMemberNotFoundError(NotFoundError):
    code = "team_member_not_found"


class InvalidTeamMemberError(InvalidInputError):
    code = "invalid_team_member"


class ReviewNotFoundError(NotFoundError):
    code = "review_not_found"


class InvalidResponseError(InvalidInputError):
    code = "invalid_review_response"


# ── Phase 4: delegation and pinned events ───────────────────────────────────


class NotCommunityOwnerError(PermissionDeniedError):
    """Only the organisation's owner (or staff) can change who manages the page."""

    code = "not_community_owner"


class ManagerUserNotFoundError(NotFoundError):
    code = "manager_user_not_found"


class InvalidManagerError(InvalidInputError):
    code = "invalid_manager"


class ManagerAlreadyExistsError(ConflictError):
    code = "manager_already_exists"


class ManagerNotFoundError(NotFoundError):
    code = "manager_not_found"


class InvalidFeaturedEventsError(InvalidInputError):
    code = "invalid_featured_events"
