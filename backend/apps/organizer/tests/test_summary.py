"""The dashboard's filtered summary and the calendar's event days.

Two things matter most: a filter NARROWS and never widens (a mistyped list is
"none", not "everything"), and an id belonging to a rival matches nothing
instead of leaking their money.
"""

from __future__ import annotations

import datetime as dt

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.events.models import Event, EventStatus

from .conftest import World

SUMMARY = "/api/v1/organizer/summary"
DAYS = "/api/v1/organizer/event-days"


def auth(user: User) -> APIClient:
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.mark.django_db
class TestSummary:
    def test_all_events_by_default(self, world: World) -> None:
        body = auth(world.owner).get(SUMMARY).json()
        assert body["totals"]["revenue_minor"] == 1_000_000
        assert body["totals"]["bookings_confirmed"] == 3
        # The expired hold is a started booking that did not confirm.
        assert body["totals"]["bookings_total"] == 4

    def test_one_event_narrows_the_totals(self, world: World) -> None:
        body = auth(world.owner).get(f"{SUMMARY}?event_ids={world.second_event.id}").json()
        assert body["totals"]["revenue_minor"] == 250_000
        assert body["totals"]["bookings_confirmed"] == 1

    def test_several_events_add_up(self, world: World) -> None:
        ids = f"{world.event.id},{world.second_event.id}"
        body = auth(world.owner).get(f"{SUMMARY}?event_ids={ids}").json()
        assert body["totals"]["revenue_minor"] == 1_000_000

    def test_a_rivals_event_id_matches_nothing(self, world: World) -> None:
        body = auth(world.owner).get(f"{SUMMARY}?event_ids={world.rival_event.id}").json()
        assert body["totals"]["revenue_minor"] == 0
        assert body["totals"]["bookings_total"] == 0

    def test_a_mistyped_list_means_none_not_everything(self, world: World) -> None:
        body = auth(world.owner).get(f"{SUMMARY}?event_ids=not-a-uuid").json()
        assert body["totals"]["revenue_minor"] == 0

    def test_series_is_dense_and_matches_the_range(self, world: World) -> None:
        today = timezone.now().date()
        start = today - dt.timedelta(days=4)
        body = auth(world.owner).get(f"{SUMMARY}?from={start}&to={today}").json()
        assert body["days"] == 5
        assert len(body["series"]["revenue"]) == 5
        assert sum(p["value"] for p in body["series"]["revenue"]) == body["totals"]["revenue_minor"]

    def test_a_reversed_range_is_swapped(self, world: World) -> None:
        today = timezone.now().date()
        start = today - dt.timedelta(days=2)
        body = auth(world.owner).get(f"{SUMMARY}?from={today}&to={start}").json()
        assert body["days"] == 3

    def test_a_range_in_the_past_has_no_sales(self, world: World) -> None:
        body = auth(world.owner).get(f"{SUMMARY}?from=2020-01-01&to=2020-01-31").json()
        assert body["totals"]["revenue_minor"] == 0
        assert body["totals"]["bookings_total"] == 0

    def test_anonymous_is_refused(self, db) -> None:
        assert APIClient().get(SUMMARY).status_code in (401, 403)


@pytest.mark.django_db
class TestEventDays:
    def test_a_live_event_marks_its_day(self, world: World) -> None:
        day = world.event.starts_at.astimezone(
            dt.timezone(dt.timedelta(hours=5, minutes=30))
        ).date()
        body = auth(world.owner).get(f"{DAYS}?from={day}&to={day}").json()
        assert [d["date"] for d in body["days"]] == [day.isoformat()]
        assert body["days"][0]["events"][0]["id"] == str(world.event.id)

    def test_a_draft_is_never_marked(self, world: World) -> None:
        day = world.second_event.starts_at.date()
        body = auth(world.owner).get(f"{DAYS}?from={day}&to={day}").json()
        assert body["days"] == []

    def test_a_multi_day_event_marks_every_day(self, world: World) -> None:
        start = timezone.now() + dt.timedelta(days=20)
        event = Event.objects.create(
            organization=world.organization,
            title="Three Day Fest",
            venue="Grounds",
            city="Goa",
            starts_at=start,
            ends_at=start + dt.timedelta(days=2, hours=1),
            status=EventStatus.LIVE,
        )
        first = start.date() - dt.timedelta(days=1)
        body = (
            auth(world.owner).get(f"{DAYS}?from={first}&to={first + dt.timedelta(days=6)}").json()
        )
        marked = [d for d in body["days"] if any(e["id"] == str(event.id) for e in d["events"])]
        assert len(marked) >= 3

    def test_a_rivals_event_is_never_listed(self, world: World) -> None:
        day = world.rival_event.starts_at.date()
        body = auth(world.owner).get(f"{DAYS}?from={day}&to={day}").json()
        assert body["days"] == []
