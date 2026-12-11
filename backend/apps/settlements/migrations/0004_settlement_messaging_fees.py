from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("settlements", "0003_payout_approval"),
    ]

    operations = [
        migrations.AddField(
            model_name="settlement",
            name="messaging_fees",
            field=models.PositiveIntegerField(default=0),
        ),
    ]
