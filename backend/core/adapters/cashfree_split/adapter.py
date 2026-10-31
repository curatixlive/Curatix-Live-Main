"""Real VendorPayoutPort: Cashfree Easy Split (`/pg/easy-split/...`).

- Create vendor:      POST /easy-split/vendors            (KYC runs at Cashfree)
- Vendor details:     GET  /easy-split/vendors/{id}
- Split after payment POST /easy-split/orders/{order}/split  (credit the share)
- On-demand transfer  POST /easy-split/vendors/{id}/transfer (pay out / move fee)
- Balance:            GET  /easy-split/vendors/{id}/balances

Amounts are rupees (numbers) at Cashfree and paise everywhere in Curatix; the
conversion happens only here. Every write carries `x-idempotency-key`, so a
retried payout can never pay twice. Cashfree's error `message` is raised — never
bank or PAN details — so a failed payout records a reason an operator can act on.

CONFIRM WITH CASHFREE before going live (their spec is ambiguous here):
`transfer_from` direction for an ON_DEMAND vendor payout and the ADJUSTMENT that
collects the fee. Both are isolated in `payout` / `collect_fee` below.
"""

from __future__ import annotations

import logging
from decimal import Decimal

import requests

from core.ports.vendor_payout_port import VendorDetails, VendorPayoutPort, VendorStatus

logger = logging.getLogger("core.adapters.cashfree_split")

_STATUS = {
    "ACTIVE": "verified",
    "BLOCKED": "rejected",
    "DELETED": "rejected",
}


class VendorPayoutError(RuntimeError):
    """Cashfree refused or failed a vendor call. The message is Cashfree's reason."""


def _rupees(minor: int) -> float:
    return float(Decimal(minor) / 100)


class CashfreeVendorPayoutAdapter(VendorPayoutPort):
    def __init__(
        self,
        *,
        client_id: str,
        client_secret: str,
        environment: str,
        api_version: str = "2025-01-01",
        schedule_option: int = 1,
    ) -> None:
        self._base = (
            "https://api.cashfree.com/pg"
            if environment == "production"
            else "https://sandbox.cashfree.com/pg"
        )
        self._headers = {
            "x-client-id": client_id,
            "x-client-secret": client_secret,
            "x-api-version": api_version,
            "Content-Type": "application/json",
        }
        self._schedule_option = schedule_option

    def _call(self, method: str, path: str, *, json=None, idempotency_key: str = "") -> dict:
        headers = dict(self._headers)
        if idempotency_key:
            headers["x-idempotency-key"] = idempotency_key
        response = requests.request(
            method, f"{self._base}{path}", headers=headers, json=json, timeout=15
        )
        try:
            body = response.json()
        except ValueError:
            body = {}
        if response.status_code >= 400:
            reason = str(body.get("message") or f"HTTP {response.status_code}")
            logger.warning("cashfree_split.failed", extra={"path": path, "reason": reason})
            raise VendorPayoutError(reason)
        return body if isinstance(body, dict) else {}

    def create_vendor(self, details: VendorDetails) -> VendorStatus:
        body = self._call(
            "POST",
            "/easy-split/vendors",
            json={
                "vendor_id": details.vendor_id,
                "status": "ACTIVE",
                "name": details.name,
                "email": details.email,
                "phone": details.phone,
                "verify_account": True,
                "dashboard_access": False,
                "schedule_option": self._schedule_option,
                "bank": {
                    "account_number": details.account_number,
                    "account_holder": details.account_holder,
                    "ifsc": details.ifsc,
                },
                "kyc_details": {
                    "account_type": "BUSINESS" if details.gstin else "INDIVIDUAL",
                    "business_type": details.business_type,
                    "pan": details.pan,
                    **({"gst": details.gstin} if details.gstin else {}),
                },
            },
            idempotency_key=f"vendor-{details.vendor_id}",
        )
        return VendorStatus(_STATUS.get(str(body.get("status", "")).upper(), "pending"))

    def vendor_status(self, vendor_id: str) -> VendorStatus:
        body = self._call("GET", f"/easy-split/vendors/{vendor_id}")
        raw = str(body.get("status", "")).upper()
        return VendorStatus(
            _STATUS.get(raw, "pending"),
            str(body.get("remarks") or body.get("status_reason") or "") if raw in _STATUS else "",
        )

    def assign_split(
        self, *, order_id: str, vendor_id: str, amount_minor: int, idempotency_key: str
    ) -> None:
        self._call(
            "POST",
            f"/easy-split/orders/{order_id}/split",
            json={
                "split": [{"vendor_id": vendor_id, "amount": _rupees(amount_minor)}],
                "disable_split": True,
            },
            idempotency_key=idempotency_key,
        )

    def payout(self, *, vendor_id: str, amount_minor: int, idempotency_key: str) -> str:
        body = self._call(
            "POST",
            f"/easy-split/vendors/{vendor_id}/transfer",
            json={
                "transfer_from": "VENDOR",
                "transfer_type": "ON_DEMAND",
                "transfer_amount": _rupees(amount_minor),
                "remark": "Curatix payout",
            },
            idempotency_key=idempotency_key,
        )
        return str(body.get("settlement_id", ""))

    def collect_fee(self, *, vendor_id: str, amount_minor: int, idempotency_key: str) -> str:
        body = self._call(
            "POST",
            f"/easy-split/vendors/{vendor_id}/transfer",
            json={
                "transfer_from": "VENDOR",
                "transfer_type": "ADJUSTMENT",
                "transfer_amount": _rupees(amount_minor),
                "remark": "Curatix instant payout fee",
            },
            idempotency_key=idempotency_key,
        )
        return str(body.get("settlement_id", ""))

    def vendor_balance(self, vendor_id: str) -> int:
        body = self._call("GET", f"/easy-split/vendors/{vendor_id}/balances")
        return int(Decimal(str(body.get("vendor_unsettled", 0))) * 100)
