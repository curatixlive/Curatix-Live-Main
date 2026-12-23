import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("community", "0001_initial"),
        ("organizations", "0005_organization_profile_fields"),
    ]

    operations = [
        migrations.CreateModel(
            name="OrganizerProfileDay",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4, editable=False, primary_key=True, serialize=False
                    ),
                ),
                ("date", models.DateField()),
                ("profile_visits", models.PositiveIntegerField(default=0)),
                ("post_views", models.PositiveIntegerField(default=0)),
                ("video_plays", models.PositiveIntegerField(default=0)),
                (
                    "organization",
                    models.ForeignKey(
                        db_index=False,
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="profile_days",
                        to="organizations.organization",
                    ),
                ),
            ],
            options={"db_table": "community_organizer_profile_day"},
        ),
        migrations.AddConstraint(
            model_name="organizerprofileday",
            constraint=models.UniqueConstraint(
                fields=("organization", "date"), name="profile_day_org_date_uniq"
            ),
        ),
    ]
