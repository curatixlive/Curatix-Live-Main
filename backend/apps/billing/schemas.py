from rest_framework import serializers


class GstProfileSerializer(serializers.Serializer):
    has_gst = serializers.BooleanField()
    gstin = serializers.CharField(required=False, allow_blank=True, max_length=15, default="")
    legal_name = serializers.CharField(required=False, allow_blank=True, max_length=200, default="")
    address = serializers.CharField(required=False, allow_blank=True, max_length=1000, default="")
    state = serializers.CharField(required=False, allow_blank=True, max_length=60, default="")
    generate_invoices = serializers.BooleanField(required=False, default=False)
    gst_included = serializers.BooleanField(required=False, default=True)
    add_gst_on_top = serializers.BooleanField(required=False, default=False)
    gst_rate_bps = serializers.IntegerField(required=False, default=1800)


class InvoiceSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    number = serializers.CharField()
    booking_id = serializers.UUIDField()
    taxable_minor = serializers.IntegerField()
    gst_minor = serializers.IntegerField()
    gst_rate_bps = serializers.IntegerField()
    platform_fee_minor = serializers.IntegerField()
    total_minor = serializers.IntegerField()
    issued_at = serializers.DateTimeField()
