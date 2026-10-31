from django.urls import path

from . import api

urlpatterns = [
    path("organizations/<uuid:organization_id>/wallet", api.WalletView.as_view(), name="wallet"),
    path(
        "organizations/<uuid:organization_id>/wallet/kyc",
        api.KycView.as_view(),
        name="wallet-kyc",
    ),
    path(
        "organizations/<uuid:organization_id>/wallet/kyc/refresh",
        api.KycRefreshView.as_view(),
        name="wallet-kyc-refresh",
    ),
    path(
        "organizations/<uuid:organization_id>/wallet/payouts",
        api.PayoutView.as_view(),
        name="wallet-payouts",
    ),
    path(
        "admin/payout-settings", api.AdminPayoutSettingsView.as_view(), name="admin-payout-settings"
    ),
    path("admin/wallet-payouts", api.AdminPayoutListView.as_view(), name="admin-wallet-payouts"),
]
