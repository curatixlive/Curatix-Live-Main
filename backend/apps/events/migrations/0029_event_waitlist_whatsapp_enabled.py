from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0028_event_schedule_config_eventslot_template_id_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="waitlist_whatsapp_enabled",
            field=models.BooleanField(default=False),
        ),
    ]
