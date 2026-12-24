"""Boundary DTOs for organiser posts (requests) — responses are built by
`post_selectors` from explicit allow-lists, never by serialising a model."""

from __future__ import annotations

from rest_framework import serializers

from .models import COMMENT_BODY_MAX, POST_BODY_MAX, PostStatus, ReportReason


class CreatePostSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=POST_BODY_MAX, trim_whitespace=True)
    publish = serializers.BooleanField(required=False, default=False)
    video_id = serializers.UUIDField(required=False, allow_null=True, default=None)


class UpdatePostSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=POST_BODY_MAX, trim_whitespace=True)


class PinSerializer(serializers.Serializer):
    pinned = serializers.BooleanField()


class PostMediaUploadSerializer(serializers.Serializer):
    image = serializers.ImageField()
    alt_text = serializers.CharField(max_length=200)


class CommentCreateSerializer(serializers.Serializer):
    body = serializers.CharField(max_length=COMMENT_BODY_MAX, trim_whitespace=True)


class ReportSerializer(serializers.Serializer):
    reason = serializers.ChoiceField(choices=ReportReason.choices)
    description = serializers.CharField(
        max_length=500, required=False, allow_blank=True, default=""
    )


class ResolveSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["hide", "dismiss", "restore"])


class ManageListQuerySerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=PostStatus.values, required=False)
