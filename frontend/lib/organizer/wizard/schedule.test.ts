import { describe, expect, it } from 'vitest';
import {
  computeWindowFromSessions,
  datesAreInRepeatedSync,
  draftScheduleToConfig,
  emptyScheduleState,
  generateDatesForPeriod,
  normalizeScheduleSessions,
  scheduleConfigToDraft,
  validateScheduleStep,
  validateSessionInputs,
} from './schedule';

describe('Schedule date generation & helpers', () => {
  it('generates every day, weekdays, and weekends accurately across range', () => {
    // 2026-12-14 is Mon, 18 is Fri, 19 is Sat, 20 is Sun
    const everyDay = generateDatesForPeriod('2026-12-14', '2026-12-20', 'every_day');
    expect(everyDay).toHaveLength(7);

    const weekdays = generateDatesForPeriod('2026-12-14', '2026-12-20', 'weekdays');
    expect(weekdays).toEqual([
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ]);

    const weekends = generateDatesForPeriod('2026-12-14', '2026-12-20', 'weekends');
    expect(weekends).toEqual(['2026-12-19', '2026-12-20']);
  });

  it('round-trips DraftSchedule <-> ScheduleConfig cleanly', () => {
    const config = draftScheduleToConfig({
      durationType: 'several_days',
      recurrenceMode: 'specific',
      sessionMode: 'multiple',
      arrangementMode: 'repeat',
      selectedDates: ['2026-12-20', '2026-12-16', '2026-12-18', '2026-12-16'],
      rangeStart: '',
      rangeEnd: '',
    });
    expect(config).toEqual({
      duration_type: 'several_days',
      recurrence_mode: 'specific',
      session_mode: 'multiple',
      arrangement_mode: 'repeat',
      selected_dates: ['2026-12-16', '2026-12-18', '2026-12-20'],
    });

    const restored = scheduleConfigToDraft(config);
    expect(restored.durationType).toBe('several_days');
    expect(restored.sessionMode).toBe('multiple');
    expect(restored.selectedDates).toEqual(['2026-12-16', '2026-12-18', '2026-12-20']);
  });

  it('validates session form fields and rejects an end equal to the start, and duplicates', () => {
    expect(validateSessionInputs({ label: '', startTime: '', endTime: '' })).toEqual({
      label: 'Session name is required.',
      startTime: 'Start time is required.',
      endTime: 'End time is required.',
    });

    // An end before the start is the NEXT morning (10:30 PM -> 12:30 AM), so it is valid.
    expect(
      validateSessionInputs({ label: 'Party', startTime: '22:30', endTime: '00:30' }),
    ).toBeNull();
    expect(
      validateSessionInputs({ label: 'Workshop', startTime: '14:00', endTime: '14:00' }),
    ).toEqual({
      endTime: 'End time cannot be the same as the start time.',
    });

    expect(
      validateSessionInputs({ label: 'Workshop', startTime: '10:00', endTime: '12:00' }, [
        { id: '1', label: 'workshop', startTime: '10:00' },
      ]),
    ).toEqual({
      duplicate: 'A session with this name and start time already exists on that date.',
    });
  });

  it('enforces completeness across all selected dates & single-session caps', () => {
    const schedule = {
      ...emptyScheduleState(),
      durationType: 'several_days' as const,
      sessionMode: 'single' as const,
      selectedDates: ['2026-12-16', '2026-12-18'],
    };

    const sessions = normalizeScheduleSessions(
      [
        {
          tempId: 's1',
          label: 'Workshop',
          startsAt: '2026-12-16T10:00',
          endsAt: '2026-12-16T12:00',
          eventDate: '2026-12-16',
        },
        {
          tempId: 's2',
          label: 'Live Performance',
          startsAt: '2026-12-16T17:00',
          endsAt: '2026-12-16T20:00',
          eventDate: '2026-12-16',
        },
      ],
      [],
    );

    const issues = validateScheduleStep(schedule, sessions);
    expect(issues.some((i) => i.message.includes('only one'))).toBe(true);
    expect(issues.some((i) => i.date === '2026-12-18')).toBe(true);
  });

  it('computes event window and detects repeated sync accurately', () => {
    const sessions = normalizeScheduleSessions(
      [
        {
          tempId: 'a1',
          label: 'Workshop',
          startsAt: '2026-12-16T10:00',
          endsAt: '2026-12-16T12:00',
          eventDate: '2026-12-16',
        },
        {
          tempId: 'a2',
          label: 'Workshop',
          startsAt: '2026-12-18T10:00',
          endsAt: '2026-12-18T12:00',
          eventDate: '2026-12-18',
        },
      ],
      [],
    );

    expect(computeWindowFromSessions(sessions)).toEqual({
      startsAt: '2026-12-16T10:00',
      endsAt: '2026-12-18T12:00',
    });
    expect(datesAreInRepeatedSync(['2026-12-16', '2026-12-18'], sessions)).toBe(true);
  });
});
