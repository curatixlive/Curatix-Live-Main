from django.apps import AppConfig


class BillingConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.billing"
    label = "billing"

    def ready(self) -> None:
        from config.di import event_bus_port
        from core import events

        from . import handlers

        event_bus_port().subscribe(events.PAYMENT_CONFIRMED, handlers.handle_payment_confirmed)
