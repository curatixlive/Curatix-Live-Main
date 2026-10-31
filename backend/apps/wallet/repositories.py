"""All ORM access for the wallet. Everything else goes through these methods."""

from __future__ import annotations

import uuid
from datetime import datetime

from django.db.models import Q, Sum
from django.utils import timezone

from .models import (
    PayoutAccount,
    PayoutRequest,
    PayoutSettings,
    PayoutStatus,
    WalletEntry,
    WalletEntryKind,
)


class PayoutAccountRepository:
    def get_for_org(self, organization_id) -> PayoutAccount | None:
        return PayoutAccount.objects.filter(organization_id=organization_id).first()

    def lock_for_org(self, organization_id) -> PayoutAccount | None:
        """SELECT ... FOR UPDATE — the one lock every payout for this org takes."""
        return (
            PayoutAccount.objects.select_for_update()
            .filter(organization_id=organization_id)
            .first()
        )

    def save(self, account: PayoutAccount) -> PayoutAccount:
        account.save()
        return account

    def list_pending(self, limit: int = 100) -> list[PayoutAccount]:
        return list(PayoutAccount.objects.filter(status="pending").order_by("updated_at")[:limit])

    def list_all(self):
        return PayoutAccount.objects.select_related("organization").order_by("-submitted_at")

    def vendor_ids_for_orgs(self, org_ids) -> dict:
        return dict(
            PayoutAccount.objects.filter(organization_id__in=list(org_ids)).values_list(
                "organization_id", "vendor_id"
            )
        )


class WalletEntryRepository:
    def add(self, **fields) -> WalletEntry | None:
        """Insert unless an entry with this `reference` exists (idempotent)."""
        entry, created = WalletEntry.objects.get_or_create(
            reference=fields.pop("reference"), defaults=fields
        )
        return entry if created else None

    def balances(self, organization_id, *, now: datetime | None = None) -> dict[str, int]:
        now = now or timezone.now()
        row = WalletEntry.objects.filter(organization_id=organization_id).aggregate(
            withdrawable=Sum("amount_minor", filter=Q(available_at__lte=now)),
            pending=Sum("amount_minor", filter=Q(available_at__gt=now)),
            earned=Sum("amount_minor", filter=Q(kind=WalletEntryKind.SALE)),
            refunded=Sum("amount_minor", filter=Q(kind=WalletEntryKind.REFUND)),
        )
        return {key: int(value or 0) for key, value in row.items()}

    def recent(self, organization_id, limit: int = 100) -> list[WalletEntry]:
        return list(
            WalletEntry.objects.filter(organization_id=organization_id)
            .select_related("event")
            .only(
                "id",
                "kind",
                "amount_minor",
                "available_at",
                "description",
                "created_at",
                "payout_id",
                "event__id",
                "event__title",
            )
            .order_by("-created_at")[:limit]
        )

    def sales_awaiting_split(self, *, older_than: datetime, limit: int = 100) -> list[WalletEntry]:
        return list(
            WalletEntry.objects.filter(
                kind=WalletEntryKind.SALE,
                split_assigned_at__isnull=True,
                created_at__lte=older_than,
                booking__isnull=False,
            )
            .select_related("booking")
            .order_by("created_at")[:limit]
        )

    def mark_split(self, entry_id, *, error: str = "") -> None:
        if error:
            WalletEntry.objects.filter(pk=entry_id).update(split_error=error[:300])
        else:
            WalletEntry.objects.filter(pk=entry_id).update(
                split_assigned_at=timezone.now(), split_error=""
            )


class PayoutRequestRepository:
    def create(self, **fields) -> PayoutRequest:
        return PayoutRequest.objects.create(**fields)

    def get(self, payout_id) -> PayoutRequest | None:
        return PayoutRequest.objects.filter(pk=payout_id).first()

    def lock(self, payout_id) -> PayoutRequest | None:
        return PayoutRequest.objects.select_for_update().filter(pk=payout_id).first()

    def save(self, payout: PayoutRequest) -> PayoutRequest:
        payout.save()
        return payout

    def due_ids(self, *, now: datetime, limit: int = 100) -> list[uuid.UUID]:
        return list(
            PayoutRequest.objects.filter(status=PayoutStatus.SCHEDULED, process_after__lte=now)
            .order_by("process_after")
            .values_list("id", flat=True)[:limit]
        )

    def for_org(self, organization_id, limit: int = 50) -> list[PayoutRequest]:
        return list(
            PayoutRequest.objects.filter(organization_id=organization_id).order_by("-created_at")[
                :limit
            ]
        )

    def list_all(self, status: str | None = None):
        queryset = PayoutRequest.objects.select_related("organization").order_by("-created_at")
        if status:
            queryset = queryset.filter(status=status)
        return queryset


class PayoutSettingsRepository:
    def singleton(self) -> PayoutSettings:
        row = PayoutSettings.objects.order_by("updated_at").first()
        return row or PayoutSettings.objects.create()

    def save(self, row: PayoutSettings) -> PayoutSettings:
        row.save()
        return row
