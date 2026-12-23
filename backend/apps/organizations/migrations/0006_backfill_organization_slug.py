"""Backfills `Organization.slug` from `name`.

Idempotent and re-runnable: it only fills rows whose slug is still blank, and it
touches ONLY the new `slug` column (`update_fields`), so no existing data and no
`updated_at` is disturbed. Reversible: the reverse blanks the column, which is
exactly the state migration 0005 left it in.

The slug function is a FROZEN COPY of `organizations.slugs.organization_slug`.
A migration is a historical record; importing the live function would let a
later change retroactively alter what this migration did.
"""

from django.db import migrations
from django.utils.text import slugify

_MAX = 80


def _slug(name: str) -> str:
    slug = slugify(name or "", allow_unicode=False)
    if len(slug) <= _MAX:
        return slug
    cut = slug[:_MAX]
    if "-" in cut:
        cut = cut.rsplit("-", 1)[0]
    return cut.strip("-")


def backfill(apps, schema_editor):
    Organization = apps.get_model("organizations", "Organization")
    for org in Organization.objects.filter(slug="").only("id", "name").iterator():
        slug = _slug(org.name)
        if slug:
            Organization.objects.filter(pk=org.pk, slug="").update(slug=slug)


def blank(apps, schema_editor):
    apps.get_model("organizations", "Organization").objects.update(slug="")


class Migration(migrations.Migration):

    dependencies = [("organizations", "0005_organization_profile_fields")]

    operations = [migrations.RunPython(backfill, blank)]
