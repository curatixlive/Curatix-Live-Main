"""One account, several companies: the dashboard can be narrowed to one of them,
and a narrowed view never includes another company's rows."""

from __future__ import annotations

import datetime as dt

import pytest
from django.utils import timezone

from apps.events.models import Event, EventStatus
from apps.organizations.models import Organization

from .test_api import auth


@pytest.mark.django_db
def test_event_rows_can_be_narrowed_to_one_organization(world):
    other_company = Organization.objects.create(owner=world.owner, name="Second Brand")
    Event.objects.create(
        organization=other_company,
        title="Second Brand Gala",
        venue="Hall",
        city="Goa",
        starts_at=timezone.now() + dt.timedelta(days=5),
        status=EventStatus.LIVE,
    )
    client = auth(world.owner)

    everything = {r["title"] for r in client.get("/api/v1/organizer/event-rows").json()["data"]}
    assert "Second Brand Gala" in everything and "Summer Sessions" in everything

    only_second = client.get(
        f"/api/v1/organizer/event-rows?organization_id={other_company.id}"
    ).json()["data"]
    assert [r["title"] for r in only_second] == ["Second Brand Gala"]

    only_first = {
        r["title"]
        for r in client.get(
            f"/api/v1/organizer/event-rows?organization_id={world.organization.id}"
        ).json()["data"]
    }
    assert "Second Brand Gala" not in only_first and "Summer Sessions" in only_first


@pytest.mark.django_db
def test_narrowing_cannot_reach_a_rivals_organization(world):
    rival_org = world.rival_event.organization
    rows = (
        auth(world.owner)
        .get(f"/api/v1/organizer/event-rows?organization_id={rival_org.id}")
        .json()["data"]
    )
    assert rows == []


@pytest.mark.django_db
def test_overview_totals_are_cached_per_organization(world):
    other_company = Organization.objects.create(owner=world.owner, name="Second Brand")
    client = auth(world.owner)
    whole = client.get("/api/v1/organizer/overview").json()
    narrowed = client.get(f"/api/v1/organizer/overview?organization_id={other_company.id}").json()
    assert narrowed["events_upcoming"] == 0
    assert whole["events_upcoming"] >= 1
