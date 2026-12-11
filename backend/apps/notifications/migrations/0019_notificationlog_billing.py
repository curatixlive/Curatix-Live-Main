from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("notifications", "0018_alter_notificationlog_type"),
    ]

    operations = [
        migrations.AddField(
            model_name="notificationlog",
            name="billable_event_id",
            field=models.UUIDField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="notificationlog",
            name="fee_minor",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddIndex(
            model_name="notificationlog",
            index=models.Index(
                fields=["billable_event_id"],
                condition=models.Q(billable_event_id__isnull=False),
                name="notiflog_billable_event",
            ),
        ),
    ]
