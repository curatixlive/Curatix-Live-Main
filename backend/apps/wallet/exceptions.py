from __future__ import annotations

from core.errors import ConflictError, InvalidInputError, NotFoundError, PermissionDeniedError


class OrganizationNotFound(NotFoundError):
    code = "organization_not_found"


class NotOrganizationOwner(PermissionDeniedError):
    code = "not_organization_owner"

    def __init__(self) -> None:
        super().__init__("Only the organisation's owner can manage its wallet.")


class InvalidKycDetails(InvalidInputError):
    code = "invalid_kyc_details"


class KycNotVerified(ConflictError):
    code = "kyc_not_verified"

    def __init__(self) -> None:
        super().__init__("Complete KYC verification before requesting a payout.")


class AlreadyVerified(ConflictError):
    code = "payout_account_verified"

    def __init__(self) -> None:
        super().__init__("This payout account is already verified.")


class InvalidPayout(InvalidInputError):
    code = "invalid_payout"


class InstantPayoutsDisabled(ConflictError):
    code = "instant_payouts_disabled"

    def __init__(self) -> None:
        super().__init__("Instant payouts are switched off right now. Use a general payout.")


class PayoutAccountError(ConflictError):
    code = "payout_provider_error"
