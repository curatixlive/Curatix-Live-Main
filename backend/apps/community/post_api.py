"""Organiser posts: public feed, engagement, management and moderation (Phase 2).

Views are thin: parse, call ONE service/selector, serialise. Public reads are
cacheable (`public`, short TTL) and carry nothing per-user — whether the caller
liked a post or may manage the feed comes from the separate `private,
no-store` `/posts/me` endpoint, the same split the forum uses.
"""

from __future__ import annotations

from typing import cast

from drf_spectacular.utils import extend_schema
from rest_framework import status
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

from .models import CommentStatus, PostStatus, ReportStatus
from .permissions import can_manage_community
from .post_repositories import CommunityPostRepository
from .post_schemas import (
    CommentCreateSerializer,
    CreatePostSerializer,
    ManageListQuerySerializer,
    PostMediaUploadSerializer,
    ReportSerializer,
    ResolveSerializer,
    UpdatePostSerializer,
)
from .post_selectors import comment_dict, media_dict, post_cards


def _short_public(response: Response) -> Response:
    response["Cache-Control"] = "public, max-age=10, s-maxage=15, stale-while-revalidate=15"
    return response


def _private(response: Response) -> Response:
    response["Cache-Control"] = "private, no-store"
    return response


class FeedPagination(CursorPagination):
    # Matches `cpost_feed_idx` (organization, -published_at, -id).
    ordering = ("-published_at", "-id")
    page_size = 10
    max_page_size = 30


class CommentPagination(CursorPagination):
    ordering = ("-created_at", "-id")
    page_size = 20
    max_page_size = 50


class ManagePagination(CursorPagination):
    ordering = ("-created_at", "-id")
    page_size = 20
    max_page_size = 50


def _org_or_404(organization_id):
    org = OrganizationRepository().get_active_by_id(organization_id)
    if org is None:
        raise OrganizationNotFoundError(str(organization_id))
    return org


# ── public ───────────────────────────────────────────────────────────────────
class PostFeedView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _org_or_404(organization_id)
        repo = CommunityPostRepository()
        paginator = FeedPagination()
        page = paginator.paginate_queryset(repo.public_feed(org.id), request)
        owner = str(org.owner_id)
        response = paginator.get_paginated_response(
            post_cards(list(page or []), repo=repo, organizer_owner_id=owner)
        )
        # Pinned posts ride on the FIRST page only; they are excluded from the
        # cursor stream so no post appears twice.
        if not request.query_params.get(paginator.cursor_query_param):
            response.data["pinned"] = post_cards(
                repo.public_pinned(org.id), repo=repo, organizer_owner_id=owner
            )
        return _short_public(response)


class PostDetailPublicView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, post_id: str) -> Response:
        from .exceptions import PostNotFoundError

        repo = CommunityPostRepository()
        post = repo.public_get(post_id)
        if post is None:
            raise PostNotFoundError("No such post.")
        org = _org_or_404(post.organization_id)
        return _short_public(
            Response(post_cards([post], repo=repo, organizer_owner_id=str(org.owner_id))[0])
        )


class PostCommentsView(APIView):
    permission_classes = [AllowAny]
    authentication_classes: list = []

    def get_throttles(self):
        return [] if self.request.method == "GET" else [WriteThrottle()]

    def get_permissions(self):
        return [AllowAny()] if self.request.method == "GET" else [IsAuthenticated()]

    def get_authenticators(self):
        if self.request.method == "GET":
            return []
        return super().get_authenticators()

    @extend_schema(responses={200: dict})
    def get(self, request: Request, post_id: str) -> Response:
        from .exceptions import PostNotFoundError

        repo = CommunityPostRepository()
        post = repo.public_get(post_id)
        if post is None:
            raise PostNotFoundError("No such post.")
        org = _org_or_404(post.organization_id)
        paginator = CommentPagination()
        page = paginator.paginate_queryset(repo.public_comments(post.id), request)
        owner = str(org.owner_id)
        return _short_public(
            paginator.get_paginated_response(
                [comment_dict(c, organizer_id=owner) for c in (page or [])]
            )
        )

    @extend_schema(request=CommentCreateSerializer, responses={201: dict})
    def post(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_engagement_service

        payload = CommentCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        comment = build_post_engagement_service().comment(
            post_id=post_id, user=cast(User, request.user), body=payload.validated_data["body"]
        )
        comment.user = cast(User, request.user)
        return Response(comment_dict(comment), status=status.HTTP_201_CREATED)


class PostsMeView(APIView):
    """Per-caller state for a feed: which of these posts they liked, and whether
    they may manage the feed. Separate from the public list so that stays shared."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _org_or_404(organization_id)
        user = cast(User, request.user)
        ids = [i for i in request.query_params.get("ids", "").split(",") if i][:50]
        liked: list[str] = []
        if ids:
            try:
                liked = CommunityPostRepository().liked_post_ids(user.id, ids)
            except Exception:  # a malformed id in the list must not 500 the feed
                liked = []
        return _private(
            Response({"can_manage": can_manage_community(user, org), "liked_post_ids": liked})
        )


class PostLikeView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(responses={200: dict})
    def put(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_engagement_service

        return _private(
            Response(
                build_post_engagement_service().like(post_id=post_id, user=cast(User, request.user))
            )
        )

    @extend_schema(responses={200: dict})
    def delete(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_engagement_service

        return _private(
            Response(
                build_post_engagement_service().unlike(
                    post_id=post_id, user=cast(User, request.user)
                )
            )
        )


class PostReportView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ReportSerializer, responses={201: dict, 200: dict})
    def post(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_engagement_service

        payload = ReportSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        created = build_post_engagement_service().report_post(
            post_id=post_id, user=cast(User, request.user), **payload.validated_data
        )
        return Response(
            {"reported": True, "already_reported": not created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class CommentDetailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(responses={204: None})
    def delete(self, request: Request, comment_id: str) -> Response:
        from config.di import build_post_engagement_service

        build_post_engagement_service().delete_comment(
            comment_id=comment_id, actor=cast(User, request.user)
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class CommentReportView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ReportSerializer, responses={201: dict, 200: dict})
    def post(self, request: Request, comment_id: str) -> Response:
        from config.di import build_post_engagement_service

        payload = ReportSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        created = build_post_engagement_service().report_comment(
            comment_id=comment_id, user=cast(User, request.user), **payload.validated_data
        )
        return Response(
            {"reported": True, "already_reported": not created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


# ── organiser management ─────────────────────────────────────────────────────
class ManagePostsView(APIView):
    """The organiser's own list (every status) and the create endpoint."""

    permission_classes = [IsAuthenticated]

    def get_throttles(self):
        return [WriteThrottle()] if self.request.method == "POST" else []

    @extend_schema(responses={200: dict})
    def get(self, request: Request, organization_id: str) -> Response:
        org = _org_or_404(organization_id)
        user = cast(User, request.user)
        if not can_manage_community(user, org):
            from .exceptions import NotCommunityManagerError

            raise NotCommunityManagerError("You cannot manage this organiser's community.")
        q = ManageListQuerySerializer(data=request.query_params)
        q.is_valid(raise_exception=True)
        repo = CommunityPostRepository()
        paginator = ManagePagination()
        page = paginator.paginate_queryset(
            repo.manage_list(org.id, status=q.validated_data.get("status")), request
        )
        return _private(
            paginator.get_paginated_response(
                post_cards(
                    list(page or []),
                    repo=repo,
                    include_status=True,
                    organizer_owner_id=str(org.owner_id),
                )
            )
        )

    @extend_schema(request=CreatePostSerializer, responses={201: dict})
    def post(self, request: Request, organization_id: str) -> Response:
        from config.di import build_post_service

        payload = CreatePostSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        post = build_post_service().create_post(
            organization_id=organization_id,
            actor=cast(User, request.user),
            body=payload.validated_data["body"],
            publish=payload.validated_data["publish"],
            video_id=payload.validated_data["video_id"],
        )
        repo = CommunityPostRepository()
        card = post_cards(
            [repo.manage_list(post.organization_id).get(pk=post.id)],
            repo=repo,
            include_status=True,
            organizer_owner_id=str(post.organization.owner_id),
        )[0]
        return _private(Response(card, status=status.HTTP_201_CREATED))


class ManagePostDetailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    def _card(self, post_id):
        repo = CommunityPostRepository()
        post = repo.manage_list(repo.get(post_id).organization_id).get(pk=post_id)
        return post_cards(
            [post],
            repo=repo,
            include_status=True,
            organizer_owner_id=str(post.organization.owner_id),
        )[0]

    @extend_schema(request=UpdatePostSerializer, responses={200: dict})
    def patch(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_service

        payload = UpdatePostSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        build_post_service().update_post(
            post_id=post_id, actor=cast(User, request.user), body=payload.validated_data["body"]
        )
        return _private(Response(self._card(post_id)))

    @extend_schema(responses={204: None})
    def delete(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_service

        build_post_service().delete_post(post_id=post_id, actor=cast(User, request.user))
        return Response(status=status.HTTP_204_NO_CONTENT)


class PostActionView(APIView):
    """publish | archive | pin | unpin — verbs, not a status field a client can
    write, so every transition goes through the service's rules."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(responses={200: dict})
    def post(self, request: Request, post_id: str, action: str) -> Response:
        from config.di import build_post_service

        service = build_post_service()
        actor = cast(User, request.user)
        if action == "publish":
            service.publish_post(post_id=post_id, actor=actor)
        elif action == "archive":
            service.archive_post(post_id=post_id, actor=actor)
        elif action in ("pin", "unpin"):
            service.set_pinned(post_id=post_id, actor=actor, pinned=action == "pin")
        else:
            from .exceptions import PostNotFoundError

            raise PostNotFoundError("Unknown action.")
        return _private(Response(ManagePostDetailView()._card(post_id)))


class PostMediaView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=PostMediaUploadSerializer, responses={201: dict})
    def post(self, request: Request, post_id: str) -> Response:
        from config.di import build_post_service

        payload = PostMediaUploadSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        media = build_post_service().add_media(
            post_id=post_id,
            actor=cast(User, request.user),
            upload=payload.validated_data["image"],
            alt_text=payload.validated_data["alt_text"],
        )
        return _private(Response(media_dict(media), status=status.HTTP_201_CREATED))


class PostMediaDetailView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [WriteThrottle]

    @extend_schema(responses={204: None})
    def delete(self, request: Request, media_id: str) -> Response:
        from config.di import build_post_service

        build_post_service().remove_media(media_id=media_id, actor=cast(User, request.user))
        return Response(status=status.HTTP_204_NO_CONTENT)


# ── platform moderation ──────────────────────────────────────────────────────
class _QueuePagination(CursorPagination):
    ordering = ("created_at", "id")
    page_size = 25
    max_page_size = 100


class ModerationPostReportsView(APIView):
    permission_classes = [IsAdminUser]

    @extend_schema(responses={200: dict})
    def get(self, request: Request) -> Response:
        st = request.query_params.get("status", ReportStatus.OPEN)
        if st not in ReportStatus.values:
            st = ReportStatus.OPEN
        paginator = _QueuePagination()
        page = paginator.paginate_queryset(CommunityPostRepository().post_reports(st), request)
        rows = [
            {
                "id": str(r.id),
                "reason": r.reason,
                "description": r.description,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
                "reporter_email": r.reporter.email,
                "post": {
                    "id": str(r.post_id),
                    "body": r.post.body,
                    "status": r.post.status,
                    "organization_id": str(r.post.organization_id),
                    "organization_name": r.post.organization.name,
                },
            }
            for r in (page or [])
        ]
        return _private(paginator.get_paginated_response(rows))


class ModerationCommentReportsView(APIView):
    permission_classes = [IsAdminUser]

    @extend_schema(responses={200: dict})
    def get(self, request: Request) -> Response:
        st = request.query_params.get("status", ReportStatus.OPEN)
        if st not in ReportStatus.values:
            st = ReportStatus.OPEN
        paginator = _QueuePagination()
        page = paginator.paginate_queryset(CommunityPostRepository().comment_reports(st), request)
        rows = [
            {
                "id": str(r.id),
                "reason": r.reason,
                "description": r.description,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
                "reporter_email": r.reporter.email,
                "comment": {
                    "id": str(r.comment_id),
                    "body": r.comment.body,
                    "status": r.comment.status,
                    "post_id": str(r.comment.post_id),
                    "organization_name": r.comment.post.organization.name,
                },
            }
            for r in (page or [])
        ]
        return _private(paginator.get_paginated_response(rows))


class ModerationPostReportResolveView(APIView):
    permission_classes = [IsAdminUser]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ResolveSerializer, responses={204: None})
    def post(self, request: Request, report_id: str) -> Response:
        from config.di import build_post_moderation_service

        payload = ResolveSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        build_post_moderation_service().resolve_post_report(
            report_id=report_id,
            actor=cast(User, request.user),
            action=payload.validated_data["action"],
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ModerationCommentReportResolveView(APIView):
    permission_classes = [IsAdminUser]
    throttle_classes = [WriteThrottle]

    @extend_schema(request=ResolveSerializer, responses={204: None})
    def post(self, request: Request, report_id: str) -> Response:
        from config.di import build_post_moderation_service

        payload = ResolveSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        build_post_moderation_service().resolve_comment_report(
            report_id=report_id,
            actor=cast(User, request.user),
            action=payload.validated_data["action"],
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


__all__ = [n for n in dir() if n.endswith("View")]
_ = (CommentStatus, PostStatus)
