from django.urls import path

from . import api

urlpatterns = [
    path(
        "organizations/<uuid:organization_id>/billing",
        api.BillingProfileView.as_view(),
        name="billing-profile",
    ),
    path(
        "organizations/<uuid:organization_id>/invoices",
        api.InvoiceListView.as_view(),
        name="billing-invoices",
    ),
]
