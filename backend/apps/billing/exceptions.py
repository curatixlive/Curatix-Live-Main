from core.errors import InvalidInputError, NotFoundError, PermissionDeniedError


class OrganizationNotFound(NotFoundError):
    code = "organization_not_found"


class NotOrganizationOwner(PermissionDeniedError):
    code = "not_organization_owner"


class InvalidGstDetails(InvalidInputError):
    code = "invalid_gst_details"
