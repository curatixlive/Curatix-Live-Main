"""Port for organiser payouts through a payment provider's vendor accounts.

Curatix never holds an organiser's money. Each organiser is a VENDOR at the
provider (Cashfree Easy Split): the provider runs their KYC, holds their share
of every ticket sale, and pays it to their bank when Curatix asks. This port is
everything the wallet needs from that provider and nothing more.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass(frozen=True)
class VendorDetails:
    vendor_id: str
    name: str
    email: str
    phone: str
    account_holder: str
    account_number: str
    ifsc: str
    pan: str
    business_type: str
    gstin: str = ""


@dataclass(frozen=True)
class VendorStatus:
    #: "pending" | "verified" | "rejected" — the provider's states mapped onto ours.
    status: str
    reason: str = ""


class VendorPayoutPort(ABC):
    @abstractmethod
    def create_vendor(self, details: VendorDetails) -> VendorStatus:
        """Register (or re-submit) the organiser as a vendor; the provider runs KYC."""

    @abstractmethod
    def vendor_status(self, vendor_id: str) -> VendorStatus:
        """Where the vendor's KYC stands now."""

    @abstractmethod
    def assign_split(
        self, *, order_id: str, vendor_id: str, amount_minor: int, idempotency_key: str
    ) -> None:
        """Credit the organiser's share of one paid order to their vendor balance."""

    @abstractmethod
    def payout(self, *, vendor_id: str, amount_minor: int, idempotency_key: str) -> str:
        """Send `amount_minor` from the vendor balance to the vendor's bank.
        Returns the provider's reference."""

    @abstractmethod
    def collect_fee(self, *, vendor_id: str, amount_minor: int, idempotency_key: str) -> str:
        """Move a payout fee from the vendor balance to the platform."""

    @abstractmethod
    def vendor_balance(self, vendor_id: str) -> int:
        """The vendor's unsettled balance held by the provider, in minor units."""

    def is_configured(self) -> bool:
        return True
