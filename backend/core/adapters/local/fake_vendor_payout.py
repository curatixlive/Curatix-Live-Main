"""Development VendorPayoutPort: an in-memory provider. KYC verifies instantly
unless the PAN starts with "REJ", and every transfer succeeds unless the amount
ends in 13 paise — enough to exercise the failure paths in tests. Production
refuses to boot with it (`core/preflight`)."""

from __future__ import annotations

import uuid
from collections import defaultdict

from core.ports.vendor_payout_port import VendorDetails, VendorPayoutPort, VendorStatus


class FakeVendorPayoutAdapter(VendorPayoutPort):
    def __init__(self) -> None:
        self._vendors: dict[str, VendorStatus] = {}
        self._balances: dict[str, int] = defaultdict(int)
        self._done: dict[str, str] = {}

    def create_vendor(self, details: VendorDetails) -> VendorStatus:
        status = (
            VendorStatus("rejected", "PAN could not be verified.")
            if details.pan.upper().startswith("REJ")
            else VendorStatus("verified")
        )
        self._vendors[details.vendor_id] = status
        return status

    def vendor_status(self, vendor_id: str) -> VendorStatus:
        return self._vendors.get(vendor_id, VendorStatus("pending"))

    def assign_split(
        self, *, order_id: str, vendor_id: str, amount_minor: int, idempotency_key: str
    ) -> None:
        if idempotency_key in self._done:
            return
        self._balances[vendor_id] += amount_minor
        self._done[idempotency_key] = "split"

    def payout(self, *, vendor_id: str, amount_minor: int, idempotency_key: str) -> str:
        if idempotency_key in self._done:
            return self._done[idempotency_key]
        if amount_minor % 100 == 13:
            raise RuntimeError("fake: bank rejected the transfer")
        self._balances[vendor_id] -= amount_minor
        ref = f"fake_payout_{uuid.uuid4().hex[:12]}"
        self._done[idempotency_key] = ref
        return ref

    def collect_fee(self, *, vendor_id: str, amount_minor: int, idempotency_key: str) -> str:
        if idempotency_key in self._done:
            return self._done[idempotency_key]
        self._balances[vendor_id] -= amount_minor
        ref = f"fake_fee_{uuid.uuid4().hex[:12]}"
        self._done[idempotency_key] = ref
        return ref

    def vendor_balance(self, vendor_id: str) -> int:
        return self._balances[vendor_id]
