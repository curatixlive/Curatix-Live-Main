import type { EventSlot } from '@/lib/api/event-content';
import type {
  ScheduleArrangementMode,
  ScheduleConfig,
  ScheduleDurationType,
  ScheduleRecurrenceMode,
  ScheduleSessionMode,
} from '@/lib/api/types';

export type {
  ScheduleArrangementMode,
  ScheduleConfig,
  ScheduleDurationType,
  ScheduleRecurrenceMode,
  ScheduleSessionMode,
};

export type ScheduleApplyScope = 'repeat_all' | 'selected_date';

export const MAX_SCHEDULE_DATES = 60;

export type DraftSchedule = {
  durationType: ScheduleDurationType;
  recurrenceMode: ScheduleRecurrenceMode;
  sessionMode: ScheduleSessionMode;
  arrangementMode: ScheduleArrangementMode;
  selectedDates: string[];
  rangeStart: string;
  rangeEnd: string;
};

export type NormalizedSession = {
  id: string;
  source: 'pending' | 'server';
  eventDate: string;
  label: string;
  startTime: string;
  endTime: string;
  startsAtLocal: string;
  endsAtLocal: string;
  templateId: string;
  isActive: boolean;
  position: number;
};

export type ScheduleValidationIssue = {
  field: string;
  message: string;
  date?: string;
};

export function emptyScheduleState(): DraftSchedule {
  return {
    durationType: 'one_day',
    recurrenceMode: 'specific',
    sessionMode: 'single',
    arrangementMode: 'repeat',
    selectedDates: [],
    rangeStart: '',
    rangeEnd: '',
  };
}

export function todayLocalDay(now = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function isIsoDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function sortUniqueDates(dates: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const item of dates) {
    if (isIsoDateString(item)) unique.add(item);
  }
  return Array.from(unique).sort();
}

function toLocalInputSimple(iso: string | null | undefined): string {
  if (!iso) return '';
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(iso)) return iso;
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/**
 * Generates YYYY-MM-DD dates between `rangeStart` and `rangeEnd` (inclusive)
 * for a given recurrence mode. Uses UTC calendar arithmetic so DST transitions
 * never shift dates or skip days.
 */
export function generateDatesForPeriod(
  rangeStart: string,
  rangeEnd: string,
  mode: ScheduleRecurrenceMode,
  limit = MAX_SCHEDULE_DATES,
): string[] {
  if (!isIsoDateString(rangeStart) || !isIsoDateString(rangeEnd)) return [];
  if (rangeStart > rangeEnd) return [];

  const [sy, sm, sd] = rangeStart.split('-').map(Number);
  const [ey, em, ed] = rangeEnd.split('-').map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  const out: string[] = [];
  while (cursor <= end && out.length < limit) {
    const weekday = cursor.getUTCDay(); // 0=Sun..6=Sat
    const include =
      mode === 'every_day' ||
      mode === 'specific' ||
      (mode === 'weekdays' && weekday >= 1 && weekday <= 5) ||
      (mode === 'weekends' && (weekday === 0 || weekday === 6));

    if (include) {
      out.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

export function formatLongDate(day: string): string {
  if (!isIsoDateString(day)) return day;
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatShortDate(day: string): string {
  if (!isIsoDateString(day)) return day;
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatTime12h(hhmm: string): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm)) return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, '0')}:${mStr} ${period}`;
}

export type PendingSessionLike = {
  tempId: string;
  startsAt: string;
  endsAt: string;
  label: string;
  eventDate?: string;
  templateId?: string;
};

/**
 * Unifies server-backed `EventSlot` rows and locally staged `PendingSlot` rows
 * into one chronologically sorted list keyed cleanly by calendar date.
 */
export function normalizeScheduleSessions(
  pending: readonly PendingSessionLike[],
  serverSlots: readonly EventSlot[],
): NormalizedSession[] {
  const items: NormalizedSession[] = [];

  serverSlots.forEach((slot, idx) => {
    const startsLocal = toLocalInputSimple(slot.starts_at);
    const endsLocal = toLocalInputSimple(slot.ends_at);
    const derivedDate = startsLocal.slice(0, 10);
    const eventDate =
      slot.event_date && isIsoDateString(slot.event_date) ? slot.event_date : derivedDate;
    items.push({
      id: slot.id,
      source: 'server',
      eventDate,
      label: slot.label ?? '',
      startTime: startsLocal.slice(11, 16),
      endTime: endsLocal.slice(11, 16),
      startsAtLocal: startsLocal,
      endsAtLocal: endsLocal,
      templateId: slot.template_id ?? '',
      isActive: slot.is_active,
      position: slot.position ?? idx,
    });
  });

  pending.forEach((slot, idx) => {
    const derivedDate = slot.startsAt.slice(0, 10);
    const eventDate =
      slot.eventDate && isIsoDateString(slot.eventDate) ? slot.eventDate : derivedDate;
    items.push({
      id: slot.tempId,
      source: 'pending',
      eventDate,
      label: slot.label ?? '',
      startTime: slot.startsAt.slice(11, 16),
      endTime: slot.endsAt.slice(11, 16),
      startsAtLocal: slot.startsAt,
      endsAtLocal: slot.endsAt,
      templateId: slot.templateId ?? '',
      isActive: true,
      position: serverSlots.length + idx,
    });
  });

  return items.sort((a, b) => {
    if (a.eventDate !== b.eventDate) return a.eventDate.localeCompare(b.eventDate);
    if (a.startTime !== b.startTime) return a.startTime.localeCompare(b.startTime);
    if (a.position !== b.position) return a.position - b.position;
    return a.label.localeCompare(b.label);
  });
}

export function groupSessionsByDate(
  selectedDates: readonly string[],
  sessions: readonly NormalizedSession[],
): Record<string, NormalizedSession[]> {
  const map: Record<string, NormalizedSession[]> = {};
  for (const d of sortUniqueDates(selectedDates)) {
    map[d] = [];
  }
  for (const s of sessions) {
    if (!s.eventDate) continue;
    if (!map[s.eventDate]) map[s.eventDate] = [];
    map[s.eventDate].push(s);
  }
  return map;
}

/**
 * Derives `Event.starts_at` (earliest active session) and `Event.ends_at`
 * (latest active session) from normalized sessions so event-level fields
 * stay synchronised with the session schedule.
 */
export function computeWindowFromSessions(sessions: readonly NormalizedSession[]): {
  startsAt: string;
  endsAt: string;
} {
  const active = sessions.filter((s) => s.isActive && s.startsAtLocal);
  if (active.length === 0) return { startsAt: '', endsAt: '' };

  let minStart = active[0].startsAtLocal;
  let maxEnd = active[0].endsAtLocal || active[0].startsAtLocal;

  for (const item of active) {
    if (item.startsAtLocal < minStart) minStart = item.startsAtLocal;
    const endCandidate = item.endsAtLocal || item.startsAtLocal;
    if (endCandidate > maxEnd) maxEnd = endCandidate;
  }
  return { startsAt: minStart, endsAt: maxEnd };
}

export function scheduleConfigToDraft(
  config: ScheduleConfig | null | undefined,
  fallbackStartsAtLocal = '',
  fallbackEndsAtLocal = '',
): DraftSchedule {
  if (config && typeof config === 'object' && config.duration_type) {
    const selectedDates = sortUniqueDates(config.selected_dates ?? []);
    return {
      durationType: config.duration_type === 'several_days' ? 'several_days' : 'one_day',
      recurrenceMode: config.recurrence_mode ?? 'specific',
      sessionMode: config.session_mode === 'multiple' ? 'multiple' : 'single',
      arrangementMode: config.arrangement_mode === 'custom' ? 'custom' : 'repeat',
      selectedDates,
      rangeStart: selectedDates[0] ?? '',
      rangeEnd: selectedDates[selectedDates.length - 1] ?? '',
    };
  }

  const startDay = fallbackStartsAtLocal ? fallbackStartsAtLocal.slice(0, 10) : '';
  const endDay = fallbackEndsAtLocal ? fallbackEndsAtLocal.slice(0, 10) : '';
  const inferredDates = sortUniqueDates([
    ...(isIsoDateString(startDay) ? [startDay] : []),
    ...(isIsoDateString(endDay) ? [endDay] : []),
  ]);
  const multi = inferredDates.length > 1;
  return {
    durationType: multi ? 'several_days' : 'one_day',
    recurrenceMode: 'specific',
    sessionMode: 'single',
    arrangementMode: 'repeat',
    selectedDates: inferredDates,
    rangeStart: inferredDates[0] ?? '',
    rangeEnd: inferredDates[inferredDates.length - 1] ?? '',
  };
}

export function draftScheduleToConfig(schedule: DraftSchedule): ScheduleConfig {
  const sortedDates = sortUniqueDates(schedule.selectedDates);
  const selected_dates =
    schedule.durationType === 'one_day' ? sortedDates.slice(0, 1) : sortedDates;
  return {
    duration_type: schedule.durationType,
    recurrence_mode: schedule.durationType === 'one_day' ? 'specific' : schedule.recurrenceMode,
    session_mode: schedule.sessionMode,
    arrangement_mode: schedule.arrangementMode,
    selected_dates,
  };
}

export type SessionFormErrors = {
  label?: string;
  startTime?: string;
  endTime?: string;
  duplicate?: string;
};

export function validateSessionInputs(
  input: { label: string; startTime: string; endTime: string },
  existingOnDate: readonly Pick<NormalizedSession, 'id' | 'label' | 'startTime'>[] = [],
  editingId?: string,
): SessionFormErrors | null {
  const errors: SessionFormErrors = {};
  const cleanLabel = input.label.trim();
  if (!cleanLabel) errors.label = 'Session name is required.';
  if (!input.startTime) errors.startTime = 'Start time is required.';
  if (!input.endTime) errors.endTime = 'End time is required.';
  // An end BEFORE the start is the next morning (a 10:30 PM show that ends at
  // 12:30 AM) — see `endDateTimeFor`. Only an identical time is refused.
  if (input.startTime && input.endTime && input.endTime === input.startTime) {
    errors.endTime = 'End time cannot be the same as the start time.';
  }
  if (cleanLabel && input.startTime) {
    const dup = existingOnDate.some(
      (s) =>
        s.id !== editingId &&
        s.startTime === input.startTime &&
        s.label.trim().toLowerCase() === cleanLabel.toLowerCase(),
    );
    if (dup) {
      errors.duplicate = 'A session with this name and start time already exists on that date.';
    }
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

export function validateScheduleStep(
  schedule: DraftSchedule,
  sessions: readonly NormalizedSession[],
): ScheduleValidationIssue[] {
  const issues: ScheduleValidationIssue[] = [];
  const dates = sortUniqueDates(schedule.selectedDates);

  if (dates.length === 0) {
    issues.push({
      field: 'selectedDates',
      message: 'Select at least one event date.',
    });
    return issues;
  }

  if (schedule.durationType === 'one_day' && dates.length !== 1) {
    issues.push({
      field: 'selectedDates',
      message: 'One-day events must have exactly one selected date.',
    });
  }

  const byDate = groupSessionsByDate(dates, sessions);

  for (const dateKey of dates) {
    const list = (byDate[dateKey] ?? []).filter((s) => s.isActive);
    if (list.length === 0) {
      issues.push({
        field: `sessions.${dateKey}`,
        date: dateKey,
        message: `Add at least one session for ${formatShortDate(dateKey)}.`,
      });
      continue;
    }

    if (schedule.sessionMode === 'single' && list.length > 1) {
      issues.push({
        field: `sessions.${dateKey}`,
        date: dateKey,
        message: `${formatShortDate(dateKey)} has multiple sessions. Keep only one for Single session mode.`,
      });
    }

    const seen = new Set<string>();
    for (const s of list) {
      const errs = validateSessionInputs({
        label: s.label,
        startTime: s.startTime,
        endTime: s.endTime,
      });
      if (errs?.label || errs?.startTime || errs?.endTime) {
        issues.push({
          field: `sessions.${dateKey}`,
          date: dateKey,
          message:
            errs.endTime ||
            errs.startTime ||
            errs.label ||
            `Fix invalid session details on ${formatShortDate(dateKey)}.`,
        });
      }
      const sig = `${s.startTime}|${s.label.trim().toLowerCase()}`;
      if (seen.has(sig)) {
        issues.push({
          field: `sessions.${dateKey}`,
          date: dateKey,
          message: `Duplicate session "${s.label.trim()}" at ${formatTime12h(s.startTime)} on ${formatShortDate(dateKey)}.`,
        });
      }
      seen.add(sig);
    }
  }

  return issues;
}

export function datesAreInRepeatedSync(
  dates: readonly string[],
  sessions: readonly NormalizedSession[],
): boolean {
  if (dates.length <= 1) return false;
  const byDate = groupSessionsByDate(dates, sessions);
  const signatures = dates.map((d) =>
    (byDate[d] ?? [])
      .filter((s) => s.isActive)
      .map((s) => `${s.label.trim()}|${s.startTime}|${s.endTime}`)
      .join(';'),
  );
  if (signatures.every((sig) => sig === '')) return false;
  return signatures.every((sig) => sig === signatures[0]);
}

export function newTemplateId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `tpl-${crypto.randomUUID().slice(0, 12)}`;
  }
  return `tpl-${Math.random().toString(36).slice(2, 10)}`;
}
