from __future__ import annotations

from rest_framework import serializers

from .models import PayoutKind
from .services import BUSINESS_TYPES


class KycRequestSerializer(serializers.Serializer):
    account_holder = serializers.CharField(max_length=120)
    account_number = serializers.CharField(max_length=30)
    account_number_confirm = serializers.CharField(max_length=30, required=False, allow_blank=True)
    ifsc = serializers.CharField(max_length=20)
    pan = serializers.CharField(max_length=20)
    business_type = serializers.ChoiceField(choices=BUSINESS_TYPES)
    gstin = serializers.CharField(max_length=20, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)


class PayoutAccountSerializer(serializers.Serializer):
    status = serializers.CharField()
    rejection_reason = serializers.CharField()
    account_holder = serializers.CharField()
    account_last4 = serializers.CharField()
    ifsc = serializers.CharField()
    pan_last4 = serializers.CharField()
    business_type = serializers.CharField()
    gstin = serializers.CharField()
    submitted_at = serializers.DateTimeField()
    verified_at = serializers.DateTimeField(allow_null=True)


class WalletEntrySerializer(serializers.Serializer):
    id = serializers.CharField()
    kind = serializers.CharField()
    amount_minor = serializers.IntegerField()
    available_at = serializers.DateTimeField()
    description = serializers.CharField()
    created_at = serializers.DateTimeField()
    event_title = serializers.SerializerMethodField()

    def get_event_title(self, entry) -> str:
        return entry.event.title if entry.event_id else ""


class PayoutSerializer(serializers.Serializer):
    id = serializers.CharField()
    kind = serializers.CharField()
    amount_minor = serializers.IntegerField()
    fee_minor = serializers.IntegerField()
    gst_minor = serializers.IntegerField()
    net_minor = serializers.IntegerField()
    status = serializers.CharField()
    process_after = serializers.DateTimeField()
    provider_ref = serializers.CharField()
    error = serializers.CharField()
    created_at = serializers.DateTimeField()
    paid_at = serializers.DateTimeField(allow_null=True)


class AdminPayoutSerializer(PayoutSerializer):
    organization_id = serializers.CharField()
    organization_name = serializers.CharField(source="organization.name")


class PayoutSettingsSerializer(serializers.Serializer):
    instant_enabled = serializers.BooleanField()
    instant_fee_bps = serializers.IntegerField(min_value=0, max_value=1000)
    gst_bps = serializers.IntegerField(min_value=0, max_value=2800)
    min_payout_minor = serializers.IntegerField(min_value=100)
    whatsapp_regular_price_minor = serializers.IntegerField(min_value=0, max_value=10_000)
    whatsapp_price_minor = serializers.IntegerField(min_value=0, max_value=10_000)


class PayoutRequestSerializer(serializers.Serializer):
    amount_minor = serializers.IntegerField(min_value=1)
    kind = serializers.ChoiceField(choices=PayoutKind.values)
    preview = serializers.BooleanField(required=False, default=False)
