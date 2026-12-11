"""Publishing refuses an event that is OVER, not one whose start merely passed.

Organisers hit a wall changing a price on an event that had started earlier, and
on a clone whose date they had not moved yet. What a listing needs is that
people can still attend: the end time when there is one, otherwise a day after
the start.
"""

from __future__ import annotations

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.events import publish_checks
from apps.events.exceptions import EventNotPublishableError
from apps.events.models import EventStatus

from .conftest import *  # noqa: F401,F403 — reuse the module's fixtures


@pytest.mark.django_db
class TestFinishedEventsAreRefused:
    def test_started_earlier_today_with_no_end_time_still_publishes(
        self, make_event, add_ticket_type
    ):
        now = timezone.now()
        event = make_event(status=EventStatus.DRAFT, starts_at=now - timedelta(hours=3))
        event.ends_at = None
        add_ticket_type(event)
        publish_checks.run_publish_checks(event)  # does not raise

    def test_in_progress_multi_day_event_publishes(self, make_event, add_ticket_type):
        now = timezone.now()
        event = make_event(status=EventStatus.DRAFT, starts_at=now - timedelta(days=2))
        event.ends_at = now + timedelta(days=1)
        add_ticket_type(event)
        publish_checks.run_publish_checks(event)

    def test_a_finished_event_is_refused_with_a_message_that_says_why(
        self, make_event, add_ticket_type
    ):
        now = timezone.now()
        event = make_event(status=EventStatus.DRAFT, starts_at=now - timedelta(days=3))
        event.ends_at = now - timedelta(days=3) + timedelta(hours=4)
        add_ticket_type(event)
        with pytest.raises(EventNotPublishableError) as caught:
            publish_checks.run_publish_checks(event)
        assert "finished" in caught.value.message.lower()
