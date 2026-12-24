"""Phase 3 endpoints: videos, team, review replies/reports and their moderation.

Thin views: parse, call ONE service/repository read, shape from an allow-list.
Public reads are `public` short-cache and carry nothing per-user; management is
`private, no-store`."""

from __future__ import annotations

from typing import cast

from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.organizations.exceptions import OrganizationNotFoundError
from apps.organizations.repositories import OrganizationRepository
from core.pagination import CursorPagination
from core.throttling import WriteThrottle

from .exceptions import NotCommunityManagerError, VideoNotFoundError
from .models import (
    RESPONSE_BODY_MAX,
    TEAM_BIO_MAX,
    VIDEO_DESC_MAX,
    VIDEO_TITLE_MAX,
    ReportReason,
    ReportStatus,
    TeamStatus,
    VideoCategory,
    VideoStatus,
)
from .permissions import can_manage_community
from .post_api import _private, _short_public
from .post_selectors import video_dict
from .showcase_repositories import ReviewResponseRepository, TeamRepository, VideoRepository


def _org_or_404(organization_id):
    org = OrganizationRepository().get_active_by_id(organization_id)
    if org is None:
        raise OrganizationNotFoundError(str(organization_id))
    return org


def _manager_org(request: Request, organization_id):
    org = _org_or_404(organization_id)
    if not can_manage_community(cast(User, request.user), org):
        raise NotCommunityManagerError("You cannot manage this organiser's community.")
    return org


# ── schemas ──────────────────────────────────────────────────────────────────
class VideoCreateSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=VIDEO_TITLE_MAX)
    url = serializers.CharField(max_length=500)
    description = serializers.CharField(
        max_length=VIDEO_DESC_MAX, required=False, allow_blank=True, default=""
    )
    category = serializers.ChoiceField(choices=VideoCategory.values, default="highlight")
    event_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    publish = serializers.BooleanField(required=False, default=True)


class VideoUpdateSerializer(serializers.Serializer):
    title = serializers.CharField(max_length=VIDEO_TITLE_MAX, required=False)
    description = serializers.CharField(max_length=VIDEO_DESC_MAX, required=False, allow_blank=True)
    category = serializers.ChoiceField(choices=VideoCategory.values, required=False)
    event_id = serializers.UUIDField(required=False, allow_null=True)
    status = serializers.ChoiceField(choices=VideoStatus.values, required=False)
    is_featured = serializers.BooleanField(required=False)


class ReorderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.UUIDField(), max_length=100)


class TeamCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    role = serializers.CharField(max_length=100)
    bio = serializers.CharField(
        max_length=TEAM_BIO_MAX, required=False, allow_blank=True, default=""
    )


class TeamUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, required=False)
    role = serializers.CharField(max_length=100, required=False)
    bio = serializers.CharField(max_length=TEAM_BIO_MAX, required=False, allow_blank=True)


class TeamPhotoSerializer(serializers.Serializer):
    image = serializers.ImageField()
    alt_text = serializers.CharField(max_length=200)


class TeamDecisionSerializer(serializers.Serializer):
    approve = serializers.BooleanField()
    reason = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")


class ResponseSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=RESPONSE_BODY_MAX, trim_whitespace=True)


class ReviewReportSerializer(serializers.Serializer):
    reason = serializers.ChoiceField(choices=ReportReason.values)
    description = serializers.CharField(
        max_length=500, required=False, allow_blank=True, default=""
    )


class ReviewResolveSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["hide", "dismiss"])


# ── shaping ──────────────────────────────────────────────────────────────────
def _video_public(v) -> dict:
    out = video_dict(v)
    out.update(
        {
            "description": v.description,
            "category": v.category,
            "is_featured": v.is_featured,
            "event": (
                {"id": str(v.event.id), "title": v.event.title, "slug": v.event.slug}
                if v.event_id and v.event
                else None
            ),
        }
    )
    return out


def _video_manage(v) -> dict:
    out = _video_public(v)
    out.update(
        {
            "status": v.status,
            "position": v.position,
            "event_id": str(v.event_id) if v.event_id else None,
        }
    )
    return out


def _team_public(m) -> dict:
    return {
        "id": str(m.id),
        "name": m.name,
        "role": m.role,
        "bio": m.bio,
        "photo_url": m.photo_url,
        "photo_alt": m.photo_alt,
    }


def _team_manage(m) -> dict:
    out = _team_public(m)
    out.update(
        {
            "status": m.status,
            "rejection_reason": m.rejection_reason,
            "position": m.position,
        }
    )
    return out


# ── videos ───────────────────────────────────────────────────────────────────
class VideosPublicView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _org_or_404(organization_id)
        rows = VideoRepository().public_list(org.id)
        return _short_public(Response({"data": [_video_public(v) for v in rows]}))


class VideosManageView(APIView):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [WriteThrottle()] if self.request.method == "POST" else []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _manager_org(request, organization_id)
        rows = VideoRepository().manage_list(org.id).select_related("event")
        return _private(Response({"data": [_video_manage(v) for v in rows]}))

    @extend_schema(request=VideoCreateSerializer, responses={201: dict})
    def post(self, request: Request, organization_id: str) -> Response:
        from config.di import build_video_service

        p = VideoCreateSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        d = p.validated_data
        v = build_video_service().add(
            organization_id=organization_id,
            actor=cast(User, request.user),
            title=d["title"],
            url=d["url"],
            description=d["description"],
            category=d["category"],
            event_id=d["event_id"],
            publish=d["publish"],
        )
        return _private(Response(_video_manage(v), status=status.HTTP_201_CREATED))


class VideoManageDetailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=VideoUpdateSerializer, responses={200: dict})
    def patch(self, request: Request, video_id: str) -> Response:
        from config.di import build_video_service

        p = VideoUpdateSerializer(data=request.data, partial=True)
        p.is_valid(raise_exception=True)
        v = build_video_service().update(
            video_id=video_id, actor=cast(User, request.user), **p.validated_data
        )
        return _private(Response(_video_manage(v)))

    @extend_schema(responses={204: None})
    def delete(self, request: Request, video_id: str) -> Response:
        from config.di import build_video_service

        build_video_service().remove(video_id=video_id, actor=cast(User, request.user))
        return Response(status=status.HTTP_204_NO_CONTENT)


class VideosReorderView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ReorderSerializer, responses={200: dict})
    def put(self, request: Request, organization_id: str) -> Response:
        from config.di import build_video_service

        p = ReorderSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        n = build_video_service().reorder(
            organization_id=organization_id,
            actor=cast(User, request.user),
            ordered_ids=[str(i) for i in p.validated_data["ids"]],
        )
        return _private(Response({"updated": n}))


# ── team ─────────────────────────────────────────────────────────────────────
class TeamPublicView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _org_or_404(organization_id)
        return _short_public(
            Response({"data": [_team_public(m) for m in TeamRepository().public_list(org.id)]})
        )


class TeamManageView(APIView):
    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [WriteThrottle()] if self.request.method == "POST" else []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _manager_org(request, organization_id)
        return _private(
            Response({"data": [_team_manage(m) for m in TeamRepository().manage_list(org.id)]})
        )

    @extend_schema(request=TeamCreateSerializer, responses={201: dict})
    def post(self, request: Request, organization_id: str) -> Response:
        from config.di import build_team_service

        p = TeamCreateSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        m = build_team_service().add(
            organization_id=organization_id, actor=cast(User, request.user), **p.validated_data
        )
        return _private(Response(_team_manage(m), status=status.HTTP_201_CREATED))


class TeamManageDetailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=TeamUpdateSerializer, responses={200: dict})
    def patch(self, request: Request, member_id: str) -> Response:
        from config.di import build_team_service

        p = TeamUpdateSerializer(data=request.data, partial=True)
        p.is_valid(raise_exception=True)
        m = build_team_service().update(
            member_id=member_id, actor=cast(User, request.user), **p.validated_data
        )
        return _private(Response(_team_manage(m)))

    @extend_schema(responses={204: None})
    def delete(self, request: Request, member_id: str) -> Response:
        from config.di import build_team_service

        build_team_service().remove(member_id=member_id, actor=cast(User, request.user))
        return Response(status=status.HTTP_204_NO_CONTENT)


class TeamPhotoView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=TeamPhotoSerializer, responses={200: dict})
    def post(self, request: Request, member_id: str) -> Response:
        from config.di import build_team_service

        p = TeamPhotoSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        m = build_team_service().set_photo(
            member_id=member_id,
            actor=cast(User, request.user),
            upload=p.validated_data["image"],
            alt_text=p.validated_data["alt_text"],
        )
        return _private(Response(_team_manage(m)))


class TeamReorderView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ReorderSerializer, responses={200: dict})
    def put(self, request: Request, organization_id: str) -> Response:
        from config.di import build_team_service

        p = ReorderSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        n = build_team_service().reorder(
            organization_id=organization_id,
            actor=cast(User, request.user),
            ordered_ids=[str(i) for i in p.validated_data["ids"]],
        )
        return _private(Response({"updated": n}))


class _Queue(CursorPagination):
    ordering = ("created_at", "id")
    page_size = 25
    max_page_size = 100


class TeamQueueView(APIView):
    """Platform queue of team members awaiting a decision."""

    permission_classes = [IsAdminUser]

    @extend_schema(responses={200: dict})
    def get(self, request: Request) -> Response:
        st = request.query_params.get("status", TeamStatus.PENDING)
        if st not in TeamStatus.values:
            st = TeamStatus.PENDING
        paginator = _Queue()
        page = paginator.paginate_queryset(TeamRepository().queue(st), request)
        rows = [
            {
                **_team_manage(m),
                "organization_id": str(m.organization_id),
                "organization_name": m.organization.name,
                "created_at": m.created_at.isoformat(),
            }
            for m in (page or [])
        ]
        return _private(paginator.get_paginated_response(rows))


class TeamDecisionView(APIView):
    permission_classes = [IsAdminUser]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=TeamDecisionSerializer, responses={200: dict})
    def post(self, request: Request, member_id: str) -> Response:
        from config.di import build_team_service

        p = TeamDecisionSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        m = build_team_service().review(
            member_id=member_id,
            actor=cast(User, request.user),
            approve=p.validated_data["approve"],
            reason=p.validated_data["reason"],
        )
        return _private(Response(_team_manage(m)))


# ── reviews ──────────────────────────────────────────────────────────────────
class ReviewResponseView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ResponseSerializer, responses={200: dict})
    def put(self, request: Request, review_id: str) -> Response:
        from config.di import build_review_reply_service

        p = ResponseSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        r = build_review_reply_service().respond(
            review_id=review_id, actor=cast(User, request.user), body=p.validated_data["body"]
        )
        return _private(Response({"body": r.body, "created_at": r.created_at.isoformat()}))

    @extend_schema(responses={204: None})
    def delete(self, request: Request, review_id: str) -> Response:
        from config.di import build_review_reply_service

        build_review_reply_service().remove_response(
            review_id=review_id, actor=cast(User, request.user)
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReviewReportView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ReviewReportSerializer, responses={201: dict, 200: dict})
    def post(self, request: Request, review_id: str) -> Response:
        from config.di import build_review_reply_service

        p = ReviewReportSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        created = build_review_reply_service().report(
            review_id=review_id, reporter=cast(User, request.user), **p.validated_data
        )
        return Response(
            {"reported": True, "already_reported": not created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class ReviewReportQueueView(APIView):
    permission_classes = [IsAdminUser]

    @extend_schema(responses={200: dict})
    def get(self, request: Request) -> Response:
        st = request.query_params.get("status", ReportStatus.OPEN)
        if st not in ReportStatus.values:
            st = ReportStatus.OPEN
        paginator = _Queue()
        page = paginator.paginate_queryset(ReviewResponseRepository().reports(st), request)
        rows = [
            {
                "id": str(r.id),
                "reason": r.reason,
                "description": r.description,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
                "reporter_email": r.reporter.email,
                "review": {
                    "id": str(r.review_id),
                    "rating": r.review.rating,
                    "body": r.review.body,
                    "status": r.review.status,
                    "event_title": r.review.event.title,
                    "organization_name": r.review.event.organization.name,
                },
            }
            for r in (page or [])
        ]
        return _private(paginator.get_paginated_response(rows))


class ReviewReportResolveView(APIView):
    permission_classes = [IsAdminUser]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ReviewResolveSerializer, responses={204: None})
    def post(self, request: Request, report_id: str) -> Response:
        from config.di import build_review_report_moderation_service

        p = ReviewResolveSerializer(data=request.data)
        p.is_valid(raise_exception=True)
        build_review_report_moderation_service().resolve(
            report_id=report_id, actor=cast(User, request.user), action=p.validated_data["action"]
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


_ = VideoNotFoundError
