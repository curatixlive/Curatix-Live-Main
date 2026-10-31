from django.contrib import admin

from .models import PayoutAccount, PayoutRequest, PayoutSettings, WalletEntry

admin.site.register(PayoutAccount)
admin.site.register(WalletEntry)
admin.site.register(PayoutRequest)
admin.site.register(PayoutSettings)
