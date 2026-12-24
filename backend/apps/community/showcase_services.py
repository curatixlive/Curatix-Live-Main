"""Phase 3 business rules: videos, team, review responses and reports.

Every manager action re-checks `can_manage_community` against the ROW'S own
organisation, and a row that is not yours answers exactly like one that does
not exist. Nothing here ever deletes a customer's review: an organiser may
REPLY to it or REPORT it, and only a platform moderator can hide it.
"""

from __future__ import annotations

import re

from django.core.files.uploadedfile import UploadedFile
from django.utils import timezone

from apps.organizations.exceptions import OrganizationNotFoundError
from apps.organizations.repositories import OrganizationRepository
from apps.reviews.models import ReviewStatus
from core.audit import record_audit
from core.errors import InvalidInputError
from core.ports.storage_port import StoragePort
from core.video_embeds import parse_video_url

from .exceptions import (
    InvalidResponseError,
    InvalidTeamMemberError,
    InvalidVideoError,
    NotCommunityManagerError,
    ReviewNotFoundError,
    TeamMemberNotFoundError,
    VideoNotFoundError,
)
from .models import (
    RESPONSE_BODY_MAX,
    TEAM_BIO_MAX,
    TEAM_MAX,
    VIDEO_DESC_MAX,
    VIDEO_TITLE_MAX,
    VIDEOS_MAX,
    ReportReason,
    ReportStatus,
    TeamStatus,
    VideoCategory,
    VideoStatus,
)
from .permissions import can_manage_community
from .showcase_repositories import ReviewResponseRepository, TeamRepository, VideoRepository

FEATURED_VIDEOS_MAX = 3
_LINK = re.compile(r"https?://|www\.", re.IGNORECASE)


def _clean(
    text: str, *, limit: int, what: str, required: bool = True, error=InvalidVideoError
) -> str:
    value = " ".join((text or "").split()) if limit <= 200 else (text or "").strip()
    if required and not value:
        raise error(f"Add {what}.")
    if len(value) > limit:
        raise error(f"Keep {what} under {limit} characters.")
    return value


def _thumbnail(provider: str, video_id: str) -> str:
    # YouTube serves a predictable still; Vimeo's needs a network call (oEmbed)
    # on a write path, so it has none and the UI draws a neutral poster.
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg" if provider == "youtube" else ""


class VideoService:
    def __init__(self, *, videos: VideoRepository, organizations: OrganizationRepository) -> None:
        self._videos = videos
        self._orgs = organizations

    def _org(self, organization_id, actor):
        org = self._orgs.get_active_by_id(organization_id)
        if org is None:
            raise OrganizationNotFoundError(str(organization_id))
        if not can_manage_community(actor, org):
            raise NotCommunityManagerError("You cannot manage this organiser's community.")
        return org

    def _video(self, video_id, actor):
        video = self._videos.get(video_id)
        if video is None or not can_manage_community(actor, video.organization):
            raise VideoNotFoundError("No such video.")
        return video

    def _check_event(self, event_id, organization_id):
        if event_id and not self._videos.event_belongs_to(event_id, organization_id):
            raise InvalidVideoError("Choose one of your own events.")

    def add(
        self,
        *,
        organization_id,
        actor,
        title,
        url,
        description="",
        category="highlight",
        event_id=None,
        publish=True,
    ):
        org = self._org(organization_id, actor)
        title = _clean(title, limit=VIDEO_TITLE_MAX, what="a title")
        description = _clean(
            description, limit=VIDEO_DESC_MAX, what="a description", required=False
        )
        if category not in VideoCategory.values:
            raise InvalidVideoError("Choose a category from the list.")
        if self._videos.count(org.id) >= VIDEOS_MAX:
            raise InvalidVideoError(f"You can showcase up to {VIDEOS_MAX} videos.")
        try:
            embed = parse_video_url(url)
        except InvalidInputError as exc:
            raise InvalidVideoError(exc.message) from exc
        self._check_event(event_id, org.id)
        from django.db import IntegrityError, transaction

        try:
            with transaction.atomic():
                return self._videos.create(
                    organization_id=org.id,
                    title=title,
                    description=description,
                    provider=embed.provider,
                    video_id=embed.video_id,
                    embed_url=embed.embed_url,
                    watch_url=embed.watch_url,
                    thumbnail_url=_thumbnail(embed.provider, embed.video_id),
                    is_vertical=embed.is_vertical,
                    category=category,
                    event_id=event_id,
                    position=self._videos.next_position(org.id),
                    status=VideoStatus.PUBLISHED if publish else VideoStatus.DRAFT,
                )
        except IntegrityError as exc:
            raise InvalidVideoError("That video is already on your page.") from exc

    def update(self, *, video_id, actor, **fields):
        video = self._video(video_id, actor)
        changes: dict = {}
        if "title" in fields:
            changes["title"] = _clean(fields["title"], limit=VIDEO_TITLE_MAX, what="a title")
        if "description" in fields:
            changes["description"] = _clean(
                fields["description"], limit=VIDEO_DESC_MAX, what="a description", required=False
            )
        if "category" in fields:
            if fields["category"] not in VideoCategory.values:
                raise InvalidVideoError("Choose a category from the list.")
            changes["category"] = fields["category"]
        if "event_id" in fields:
            self._check_event(fields["event_id"], video.organization_id)
            changes["event_id"] = fields["event_id"]
        if "status" in fields:
            if fields["status"] not in VideoStatus.values:
                raise InvalidVideoError("A video is either draft or published.")
            changes["status"] = fields["status"]
            if fields["status"] == VideoStatus.DRAFT:
                changes["is_featured"] = False
        if "is_featured" in fields:
            if fields["is_featured"]:
                effective = changes.get("status", video.status)
                if effective != VideoStatus.PUBLISHED:
                    raise InvalidVideoError("Only a published video can be featured.")
                if (
                    not video.is_featured
                    and self._videos.featured_count(video.organization_id, exclude_id=video.id)
                    >= FEATURED_VIDEOS_MAX
                ):
                    raise InvalidVideoError(
                        f"Feature up to {FEATURED_VIDEOS_MAX} videos. Unfeature one first."
                    )
            changes["is_featured"] = bool(fields["is_featured"])
        if changes:
            self._videos.update(video.id, **changes)
        return self._videos.get(video.id)

    def remove(self, *, video_id, actor) -> None:
        video = self._video(video_id, actor)
        self._videos.soft_delete(video.id)

    def reorder(self, *, organization_id, actor, ordered_ids: list[str]) -> int:
        org = self._org(organization_id, actor)
        return self._videos.set_positions(org.id, ordered_ids)


class TeamService:
    def __init__(
        self, *, team: TeamRepository, organizations: OrganizationRepository, storage: StoragePort
    ) -> None:
        self._team = team
        self._orgs = organizations
        self._storage = storage

    def _org(self, organization_id, actor):
        org = self._orgs.get_active_by_id(organization_id)
        if org is None:
            raise OrganizationNotFoundError(str(organization_id))
        if not can_manage_community(actor, org):
            raise NotCommunityManagerError("You cannot manage this organiser's community.")
        return org

    def _member(self, member_id, actor):
        m = self._team.get(member_id)
        if m is None or not can_manage_community(actor, m.organization):
            raise TeamMemberNotFoundError("No such team member.")
        return m

    def add(self, *, organization_id, actor, name, role, bio=""):
        org = self._org(organization_id, actor)
        if self._team.count(org.id) >= TEAM_MAX:
            raise InvalidTeamMemberError(f"A team page can list up to {TEAM_MAX} people.")
        name = _clean(name, limit=100, what="a name", error=InvalidTeamMemberError)
        role = _clean(role, limit=100, what="a role", error=InvalidTeamMemberError)
        bio = _clean(
            bio, limit=TEAM_BIO_MAX, what="a bio", required=False, error=InvalidTeamMemberError
        )
        if _LINK.search(bio):
            raise InvalidTeamMemberError("Leave links out of the bio.")
        return self._team.create(
            organization_id=org.id,
            name=name,
            role=role,
            bio=bio,
            created_by_id=actor.id,
            position=self._team.count(org.id),
        )

    def update(self, *, member_id, actor, **fields):
        m = self._member(member_id, actor)
        changes: dict = {}
        if "name" in fields:
            changes["name"] = _clean(
                fields["name"], limit=100, what="a name", error=InvalidTeamMemberError
            )
        if "role" in fields:
            changes["role"] = _clean(
                fields["role"], limit=100, what="a role", error=InvalidTeamMemberError
            )
        if "bio" in fields:
            bio = _clean(
                fields["bio"],
                limit=TEAM_BIO_MAX,
                what="a bio",
                required=False,
                error=InvalidTeamMemberError,
            )
            if _LINK.search(bio):
                raise InvalidTeamMemberError("Leave links out of the bio.")
            changes["bio"] = bio
        if changes:
            changes.update(self._back_to_review(m))
            self._team.update(m.id, **changes)
        return self._team.get(m.id)

    @staticmethod
    def _back_to_review(m) -> dict:
        """Any change to what the public sees withdraws the approval until a
        moderator has seen the new version — otherwise approval is a loophole."""
        return {
            "status": TeamStatus.PENDING,
            "rejection_reason": "",
            "reviewed_at": None,
            "reviewed_by_id": None,
        }

    def set_photo(self, *, member_id, actor, upload: UploadedFile, alt_text: str):
        m = self._member(member_id, actor)
        alt = (alt_text or "").strip()
        if not alt:
            raise InvalidTeamMemberError("Describe the photo (alt text) so everyone can read it.")
        if len(alt) > 200:
            raise InvalidTeamMemberError("Keep the description under 200 characters.")
        from core.uploads import CREW_PORTRAIT_SPEC, storage_path, validate_image

        content_type = validate_image(upload, spec=CREW_PORTRAIT_SPEC)
        path = storage_path(
            prefix="community-team",
            owner_id=str(m.organization_id),
            filename=getattr(upload, "name", "") or "",
        )
        url = self._storage.upload(path=path, content=upload.read(), content_type=content_type)
        self._team.update(m.id, photo_url=url, photo_alt=alt, **self._back_to_review(m))
        return self._team.get(m.id)

    def remove(self, *, member_id, actor) -> None:
        self._team.soft_delete(self._member(member_id, actor).id)

    def reorder(self, *, organization_id, actor, ordered_ids: list[str]) -> int:
        org = self._org(organization_id, actor)
        return self._team.set_positions(org.id, ordered_ids)

    def review(self, *, member_id, actor, approve: bool, reason: str = ""):
        """Platform moderation. Staff only, re-checked here, audited."""
        if not getattr(actor, "is_staff", False):
            raise NotCommunityManagerError("Only platform staff can review team members.")
        m = self._team.get(member_id)
        if m is None:
            raise TeamMemberNotFoundError("No such team member.")
        reason = (reason or "").strip()[:200]
        if not approve and not reason:
            raise InvalidTeamMemberError("Say why it was not approved so the organiser can fix it.")
        self._team.update(
            m.id,
            status=TeamStatus.APPROVED if approve else TeamStatus.REJECTED,
            rejection_reason="" if approve else reason,
            reviewed_at=timezone.now(),
            reviewed_by_id=actor.id,
        )
        record_audit(
            actor_id=str(actor.id),
            action="community.team_approved" if approve else "community.team_rejected",
            target_type="team_member",
            target_id=str(m.id),
            metadata={"organization_id": str(m.organization_id), "reason": reason},
        )
        return self._team.get(m.id)


class ReviewReplyService:
    """Official responses and reports on reviews. Never removes a review."""

    def __init__(self, *, reviews: ReviewResponseRepository) -> None:
        self._reviews = reviews

    def _manageable(self, review_id, actor):
        review = self._reviews.published_review(review_id)
        if review is None or not can_manage_community(actor, review.event.organization):
            raise ReviewNotFoundError("No such review.")
        return review

    def respond(self, *, review_id, actor, body: str):
        review = self._manageable(review_id, actor)
        text = (body or "").strip()
        if not text:
            raise InvalidResponseError("Write your response.")
        if len(text) > RESPONSE_BODY_MAX:
            raise InvalidResponseError(f"Keep it under {RESPONSE_BODY_MAX} characters.")
        if len(_LINK.findall(text)) > 1:
            raise InvalidResponseError("Use at most one link in a response.")
        return self._reviews.upsert_response(review_id=review.id, author_id=actor.id, body=text)

    def remove_response(self, *, review_id, actor) -> None:
        review = self._manageable(review_id, actor)
        if self._reviews.delete_response(review.id):
            record_audit(
                actor_id=str(actor.id),
                action="community.review_response_removed",
                target_type="review",
                target_id=str(review.id),
                metadata={},
            )

    def report(self, *, review_id, reporter, reason: str, description: str = "") -> bool:
        review = self._reviews.published_review(review_id)
        if review is None:
            raise ReviewNotFoundError("No such review.")
        if reason not in ReportReason.values:
            raise InvalidResponseError("Choose a reason from the list.")
        if review.user_id == reporter.id:
            raise InvalidResponseError("You cannot report your own review.")
        # Only the reviewed organiser (or staff) reports: a review is a customer's
        # statement about THIS organiser, and open reporting is a brigading tool.
        if not can_manage_community(reporter, review.event.organization):
            raise ReviewNotFoundError("No such review.")
        return self._reviews.report(
            review_id=review.id,
            reporter_id=reporter.id,
            reason=reason,
            description=(description or "").strip()[:500],
        )


class ReviewReportModerationService:
    def __init__(self, *, reviews: ReviewResponseRepository, review_service) -> None:
        self._reviews = reviews
        self._review_service = review_service

    def resolve(self, *, report_id, actor, action: str):
        if not getattr(actor, "is_staff", False):
            raise NotCommunityManagerError("Only platform staff can moderate reviews.")
        if action not in ("hide", "dismiss"):
            raise InvalidResponseError("Choose hide or dismiss.")
        report = self._reviews.get_report(report_id)
        if report is None:
            raise ReviewNotFoundError("No such report.")
        if action == "hide":
            # Through the reviews service so the event's rating counters stay honest.
            self._review_service.set_moderation(
                review_id=report.review_id, status=ReviewStatus.HIDDEN
            )
            new = ReportStatus.ACTIONED
        else:
            new = ReportStatus.DISMISSED
        self._reviews.resolve_reports(report.review_id, status=new, actor_id=actor.id)
        record_audit(
            actor_id=str(actor.id),
            action=f"community.review_{action}",
            target_type="review",
            target_id=str(report.review_id),
            metadata={"report_id": str(report.id)},
        )
