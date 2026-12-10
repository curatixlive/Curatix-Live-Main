'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import {
  addSlot,
  fetchOwnerSlots,
  removeSlot,
  updateSlot,
  type EventSlot,
} from '@/lib/api/event-content';
import { ApiError } from '@/lib/api/errors';
import {
  Button,
  Modal,
  ModalContent,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  RadioGroup,
  RadioGroupItem,
} from '@/components/ui';
import {
  endDateTimeFor,
  joinDateTime,
  tempId,
  type Draft,
  type Issue,
  type PendingSlot,
} from '@/lib/organizer/wizard/model';
import {
  computeWindowFromSessions,
  formatLongDate,
  formatTime12h,
  generateDatesForPeriod,
  groupSessionsByDate,
  newTemplateId,
  normalizeScheduleSessions,
  sortUniqueDates,
  type DraftSchedule,
  type NormalizedSession,
  type ScheduleApplyScope,
  type ScheduleArrangementMode,
  type ScheduleDurationType,
  type ScheduleRecurrenceMode,
  type ScheduleSessionMode,
} from '@/lib/organizer/wizard/schedule';
import { ScheduleDateSelector } from './schedule-calendar';
import { ScheduleSessionsSection, type SessionDraftInput } from './schedule-sessions';

type ConfirmDialogState =
  | { kind: 'none' }
  | {
      kind: 'to_one_day';
      candidateDates: string[];
    }
  | {
      kind: 'to_single_session';
      multiDates: string[];
    }
  | {
      kind: 'remove_date';
      dateKey: string;
      sessionCount: number;
    }
  | {
      kind: 'recurrence_drop';
      nextMode: ScheduleRecurrenceMode;
      generatedDates: string[];
      droppedDatesWithSessions: string[];
    }
  | {
      kind: 'repeat_conflict';
      input: SessionDraftInput;
      datesWithExisting: string[];
    }
  | {
      kind: 'custom_to_repeat';
      datesWithSessions: string[];
    }
  | {
      kind: 'apply_date_to_all';
      sourceDate: string;
    };

export function SchedulePanel({
  draft,
  update,
  issues,
}: {
  draft: Draft;
  update: (patch: Partial<Draft>) => void;
  issues: Issue[];
}) {
  const queryClient = useQueryClient();
  const eventId = draft.eventId || null;

  const slotsQuery = useQuery({
    queryKey: ['event-slots', eventId],
    queryFn: () => fetchOwnerSlots(eventId as string),
    enabled: Boolean(eventId),
  });

  const serverSlots: readonly EventSlot[] = React.useMemo(
    () => (eventId ? (slotsQuery.data ?? []) : []),
    [eventId, slotsQuery.data],
  );

  const sessions = React.useMemo(
    () => normalizeScheduleSessions(draft.pendingSlots, serverSlots),
    [draft.pendingSlots, serverSlots],
  );

  const sessionsByDate = React.useMemo(
    () => groupSessionsByDate(draft.schedule.selectedDates, sessions),
    [draft.schedule.selectedDates, sessions],
  );

  const [busy, setBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [dialog, setDialog] = React.useState<ConfirmDialogState>({ kind: 'none' });
  const hydratedSlotsForRef = React.useRef<string | null>(null);

  // Align legacy or freshly-flushed server slots into schedule metadata once on load
  React.useEffect(() => {
    if (!eventId || !slotsQuery.isSuccess) return;
    if (hydratedSlotsForRef.current === eventId) return;
    hydratedSlotsForRef.current = eventId;
    if (serverSlots.length === 0) return;

    const slotNorm = normalizeScheduleSessions([], serverSlots);
    const slotDates = sortUniqueDates(slotNorm.map((s) => s.eventDate));
    const mergedDates = sortUniqueDates([...draft.schedule.selectedDates, ...slotDates]);
    const hasMultiPerDay = mergedDates.some(
      (d) => slotNorm.filter((s) => s.eventDate === d && s.isActive).length > 1,
    );
    const nextDuration = mergedDates.length > 1 ? 'several_days' : draft.schedule.durationType;
    const nextSessionMode = hasMultiPerDay ? 'multiple' : draft.schedule.sessionMode;

    if (
      nextDuration !== draft.schedule.durationType ||
      nextSessionMode !== draft.schedule.sessionMode ||
      mergedDates.join(',') !== draft.schedule.selectedDates.join(',')
    ) {
      update({
        schedule: {
          ...draft.schedule,
          durationType: nextDuration,
          sessionMode: nextSessionMode,
          selectedDates: mergedDates,
        },
      });
    }
  }, [eventId, slotsQuery.isSuccess, serverSlots, draft.schedule, update]);

  // Modal selection state
  const [keepOneDay, setKeepOneDay] = React.useState<string>('');
  const [keepSessionByDate, setKeepSessionByDate] = React.useState<Record<string, string>>({});
  const [repeatSourceDate, setRepeatSourceDate] = React.useState<string>('');

  const invalidateSlots = React.useCallback(() => {
    if (!eventId) return;
    void queryClient.invalidateQueries({ queryKey: ['event-slots', eventId] });
    void queryClient.invalidateQueries({ queryKey: ['event-content', eventId] });
    void queryClient.invalidateQueries({ queryKey: ['event-tiers', eventId] });
  }, [eventId, queryClient]);

  // Keep event-level startsAt/endsAt synchronised with configured sessions.
  React.useEffect(() => {
    if (sessions.length === 0) return;
    const { startsAt, endsAt } = computeWindowFromSessions(sessions);
    if (!startsAt) return;
    if (startsAt !== draft.startsAt || endsAt !== draft.endsAt) {
      update({ startsAt, endsAt });
    }
  }, [sessions, draft.startsAt, draft.endsAt, update]);

  // Helper to update draft.schedule + derived startsAt/endsAt cleanly.
  const patchSchedule = React.useCallback(
    (nextSchedule: DraftSchedule, nextPending?: PendingSlot[]) => {
      const targetPending = nextPending ?? draft.pendingSlots;
      const nextSessions = normalizeScheduleSessions(targetPending, serverSlots);
      const win = computeWindowFromSessions(nextSessions);
      update({
        schedule: nextSchedule,
        ...(nextPending !== undefined ? { pendingSlots: nextPending } : {}),
        ...(win.startsAt ? { startsAt: win.startsAt, endsAt: win.endsAt } : {}),
      });
    },
    [draft.pendingSlots, serverSlots, update],
  );

  // Low-level session writers working across pending (pre-create) & server (post-create).
  const createOneSession = React.useCallback(
    async (
      day: string,
      input: SessionDraftInput,
      templateId = '',
      currentPending: PendingSlot[] = draft.pendingSlots,
    ): Promise<PendingSlot[] | null> => {
      const startsAt = joinDateTime(day, input.startTime);
      const endsAt = endDateTimeFor(day, input.startTime, input.endTime);
      if (!eventId) {
        const created: PendingSlot = {
          tempId: tempId(),
          startsAt,
          endsAt,
          label: input.label.trim(),
          eventDate: day,
          templateId,
        };
        return [...currentPending, created];
      }
      await addSlot(eventId, {
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(endsAt).toISOString(),
        label: input.label.trim(),
        event_date: day,
        template_id: templateId,
      });
      return null;
    },
    [draft.pendingSlots, eventId],
  );

  const deleteSessionsList = React.useCallback(
    async (toRemove: readonly NormalizedSession[]): Promise<boolean> => {
      if (toRemove.length === 0) return true;
      const removePendingIds = new Set(
        toRemove.filter((s) => s.source === 'pending').map((s) => s.id),
      );
      const serverIds = toRemove.filter((s) => s.source === 'server').map((s) => s.id);

      if (serverIds.length && eventId) {
        for (const id of serverIds) {
          await removeSlot(eventId, id);
        }
        invalidateSlots();
      }
      if (removePendingIds.size > 0) {
        update({
          pendingSlots: draft.pendingSlots.filter((p) => !removePendingIds.has(p.tempId)),
        });
      }
      return true;
    },
    [draft.pendingSlots, eventId, invalidateSlots, update],
  );

  // ── 1. Duration switching (with Edge Case 1 confirmation) ──────────────────
  const handleDurationChange = (next: ScheduleDurationType) => {
    if (next === draft.schedule.durationType) return;
    setActionError(null);

    if (next === 'one_day') {
      const dates = draft.schedule.selectedDates;
      if (dates.length > 1) {
        const datesWithSessions = dates.filter((d) => (sessionsByDate[d] ?? []).length > 0);
        if (datesWithSessions.length > 1 || (datesWithSessions.length === 1 && dates.length > 1)) {
          const defaultKeep = datesWithSessions[0] ?? dates[0];
          setKeepOneDay(defaultKeep);
          setDialog({ kind: 'to_one_day', candidateDates: dates });
          return;
        }
        patchSchedule({
          ...draft.schedule,
          durationType: 'one_day',
          recurrenceMode: 'specific',
          selectedDates: [dates[0]],
        });
        return;
      }
      patchSchedule({
        ...draft.schedule,
        durationType: 'one_day',
        recurrenceMode: 'specific',
      });
      return;
    }

    patchSchedule({
      ...draft.schedule,
      durationType: 'several_days',
    });
  };

  // ── 2. Date selection / recurrence / removal (Cases 5 & 6) ────────────────
  const handleRecurrenceChange = (nextMode: ScheduleRecurrenceMode) => {
    setActionError(null);
    if (nextMode === 'specific') {
      patchSchedule({ ...draft.schedule, recurrenceMode: 'specific' });
      return;
    }
    const start = draft.schedule.rangeStart;
    const end = draft.schedule.rangeEnd;
    if (!start || !end || start === end) {
      // Seed defaults cleanly for the period inputs without dropping existing dates
      const defaultStart = draft.schedule.selectedDates[0] ?? '';
      patchSchedule({
        ...draft.schedule,
        recurrenceMode: nextMode,
        rangeStart: defaultStart,
        rangeEnd:
          draft.schedule.selectedDates[draft.schedule.selectedDates.length - 1] ?? defaultStart,
      });
      return;
    }
    const generated = generateDatesForPeriod(start, end, nextMode);
    const droppedWithSessions = draft.schedule.selectedDates.filter(
      (d) => !generated.includes(d) && (sessionsByDate[d] ?? []).length > 0,
    );
    if (droppedWithSessions.length > 0) {
      setDialog({
        kind: 'recurrence_drop',
        nextMode,
        generatedDates: generated,
        droppedDatesWithSessions: droppedWithSessions,
      });
      return;
    }
    const nextDates = sortUniqueDates([
      ...generated,
      ...draft.schedule.selectedDates.filter((d) => (sessionsByDate[d] ?? []).length > 0),
    ]);
    patchSchedule({
      ...draft.schedule,
      recurrenceMode: nextMode,
      rangeStart: start,
      rangeEnd: end,
      selectedDates: nextDates,
    });
  };

  const handlePeriodChange = (start: string, end: string) => {
    setActionError(null);
    const generated = generateDatesForPeriod(start, end, draft.schedule.recurrenceMode);
    const droppedWithSessions = draft.schedule.selectedDates.filter(
      (d) => !generated.includes(d) && (sessionsByDate[d] ?? []).length > 0,
    );
    if (droppedWithSessions.length > 0) {
      setDialog({
        kind: 'recurrence_drop',
        nextMode: draft.schedule.recurrenceMode,
        generatedDates: generated,
        droppedDatesWithSessions: droppedWithSessions,
      });
      // Update visible range endpoints immediately while confirmation decides dropped dates
      patchSchedule({
        ...draft.schedule,
        rangeStart: start,
        rangeEnd: end,
      });
      return;
    }
    const preservedSessionDates = draft.schedule.selectedDates.filter(
      (d) => (sessionsByDate[d] ?? []).length > 0,
    );
    patchSchedule({
      ...draft.schedule,
      rangeStart: start,
      rangeEnd: end,
      selectedDates: sortUniqueDates([...generated, ...preservedSessionDates]),
    });
  };

  const handleRemoveDate = (day: string) => {
    setActionError(null);
    const existing = sessionsByDate[day] ?? [];
    if (existing.length > 0) {
      setDialog({ kind: 'remove_date', dateKey: day, sessionCount: existing.length });
      return;
    }
    const nextDates = draft.schedule.selectedDates.filter((d) => d !== day);
    patchSchedule({ ...draft.schedule, selectedDates: nextDates });
  };

  const handleToggleDate = async (day: string) => {
    setActionError(null);
    if (draft.schedule.durationType === 'one_day') {
      const currentDay = draft.schedule.selectedDates[0];
      if (currentDay === day) return;
      // Move any configured session(s) on the previous single date cleanly to the newly chosen date
      const existing = currentDay ? (sessionsByDate[currentDay] ?? []) : [];
      if (existing.length > 0) {
        setBusy(true);
        try {
          if (eventId) {
            for (const s of existing) {
              if (s.source === 'server') {
                await updateSlot(eventId, s.id, {
                  starts_at: new Date(joinDateTime(day, s.startTime)).toISOString(),
                  ends_at: new Date(endDateTimeFor(day, s.startTime, s.endTime)).toISOString(),
                  event_date: day,
                });
              }
            }
            invalidateSlots();
          }
          const updatedPending = draft.pendingSlots.map((p) => {
            if ((p.eventDate || p.startsAt.slice(0, 10)) !== currentDay) return p;
            return {
              ...p,
              startsAt: joinDateTime(day, p.startsAt.slice(11, 16)),
              endsAt: endDateTimeFor(day, p.startsAt.slice(11, 16), p.endsAt.slice(11, 16)),
              eventDate: day,
            };
          });
          patchSchedule({ ...draft.schedule, selectedDates: [day] }, updatedPending);
        } catch (err) {
          setActionError(
            err instanceof ApiError ? err.message : 'Could not move sessions to the new date.',
          );
        } finally {
          setBusy(false);
        }
        return;
      }
      patchSchedule({ ...draft.schedule, selectedDates: [day] });
      return;
    }

    // Several days: toggle date on/off without copying sessions onto newly added dates (Case 5)
    if (draft.schedule.selectedDates.includes(day)) {
      handleRemoveDate(day);
      return;
    }
    if (draft.schedule.selectedDates.length >= 60) {
      setActionError('An event can have at most 60 scheduled dates.');
      return;
    }
    patchSchedule({
      ...draft.schedule,
      selectedDates: sortUniqueDates([...draft.schedule.selectedDates, day]),
    });
  };

  // ── 3. Session mode switching (Edge Case 2) ───────────────────────────────
  const handleSessionModeChange = (nextMode: ScheduleSessionMode) => {
    setActionError(null);
    if (nextMode === draft.schedule.sessionMode) return;
    if (nextMode === 'single') {
      const multiDates = draft.schedule.selectedDates.filter(
        (d) => (sessionsByDate[d] ?? []).length > 1,
      );
      if (multiDates.length > 0) {
        const defaults: Record<string, string> = {};
        for (const d of multiDates) {
          defaults[d] = sessionsByDate[d][0].id;
        }
        setKeepSessionByDate(defaults);
        setDialog({ kind: 'to_single_session', multiDates });
        return;
      }
    }
    patchSchedule({ ...draft.schedule, sessionMode: nextMode });
  };

  // ── 4. Arrangement switching (Edge Cases 3 & 4) ───────────────────────────
  const handleArrangementChange = (nextArrangement: ScheduleArrangementMode) => {
    setActionError(null);
    if (nextArrangement === draft.schedule.arrangementMode) return;
    if (nextArrangement === 'custom') {
      // Case 3: preserve existing sessions cleanly as independently editable
      patchSchedule({ ...draft.schedule, arrangementMode: 'custom' });
      return;
    }
    // Case 4: switching Customise -> Repeat
    const datesWithSessions = draft.schedule.selectedDates.filter(
      (d) => (sessionsByDate[d] ?? []).length > 0,
    );
    if (datesWithSessions.length > 0) {
      setRepeatSourceDate(datesWithSessions[0]);
      setDialog({ kind: 'custom_to_repeat', datesWithSessions });
      return;
    }
    patchSchedule({ ...draft.schedule, arrangementMode: 'repeat' });
  };

  // ── Scenario A: Single day + Single session auto/explicit save ─────────────
  const handleSaveSingleSession = React.useCallback(
    async (dateKey: string, input: SessionDraftInput, existing?: NormalizedSession) => {
      setActionError(null);
      setBusy(true);
      try {
        const startsAtLocal = joinDateTime(dateKey, input.startTime);
        const endsAtLocal = endDateTimeFor(dateKey, input.startTime, input.endTime);

        if (!existing) {
          const nextPending = await createOneSession(dateKey, input, '');
          if (nextPending) {
            patchSchedule(draft.schedule, nextPending);
          } else {
            invalidateSlots();
            update({ startsAt: startsAtLocal, endsAt: endsAtLocal });
          }
          return;
        }

        if (existing.source === 'pending') {
          const nextPending = draft.pendingSlots.map((p) =>
            p.tempId === existing.id
              ? {
                  ...p,
                  label: input.label.trim(),
                  startsAt: startsAtLocal,
                  endsAt: endsAtLocal,
                  eventDate: dateKey,
                }
              : p,
          );
          patchSchedule(draft.schedule, nextPending);
          return;
        }

        if (eventId) {
          await updateSlot(eventId, existing.id, {
            label: input.label.trim(),
            starts_at: new Date(startsAtLocal).toISOString(),
            ends_at: new Date(endsAtLocal).toISOString(),
            event_date: dateKey,
          });
          invalidateSlots();
          update({ startsAt: startsAtLocal, endsAt: endsAtLocal });
        }
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : 'Could not save session.');
      } finally {
        setBusy(false);
      }
    },
    [
      createOneSession,
      draft.pendingSlots,
      draft.schedule,
      eventId,
      invalidateSlots,
      patchSchedule,
      update,
    ],
  );

  // ── Add session(s) for one date or repeated across all dates ──────────────
  const executeAddRepeated = React.useCallback(
    async (mode: 'append' | 'replace', input: SessionDraftInput): Promise<boolean> => {
      const dates = draft.schedule.selectedDates;
      const tpl = newTemplateId();
      setActionError(null);
      setBusy(true);
      try {
        let workingPending = [...draft.pendingSlots];
        if (mode === 'replace') {
          const toRemove = dates.flatMap((d) => sessionsByDate[d] ?? []);
          const pendingRm = new Set(
            toRemove.filter((s) => s.source === 'pending').map((s) => s.id),
          );
          workingPending = workingPending.filter((p) => !pendingRm.has(p.tempId));
          if (eventId) {
            for (const s of toRemove) {
              if (s.source === 'server') {
                await removeSlot(eventId, s.id);
              }
            }
          }
        }

        for (const day of dates) {
          const currentOnDay = mode === 'replace' ? [] : (sessionsByDate[day] ?? []);
          const alreadyHasSame = currentOnDay.some(
            (s) =>
              s.startTime === input.startTime &&
              s.label.trim().toLowerCase() === input.label.trim().toLowerCase(),
          );
          if (alreadyHasSame) continue;

          if (!eventId) {
            const created: PendingSlot = {
              tempId: tempId(),
              startsAt: joinDateTime(day, input.startTime),
              endsAt: endDateTimeFor(day, input.startTime, input.endTime),
              label: input.label.trim(),
              eventDate: day,
              templateId: tpl,
            };
            workingPending.push(created);
          } else {
            await addSlot(eventId, {
              starts_at: new Date(joinDateTime(day, input.startTime)).toISOString(),
              ends_at: new Date(endDateTimeFor(day, input.startTime, input.endTime)).toISOString(),
              label: input.label.trim(),
              event_date: day,
              template_id: tpl,
            });
          }
        }

        if (!eventId) {
          patchSchedule(draft.schedule, workingPending);
        } else {
          invalidateSlots();
        }
        return true;
      } catch (err) {
        setActionError(
          err instanceof ApiError ? err.message : 'Could not apply sessions to all dates.',
        );
        return false;
      } finally {
        setBusy(false);
      }
    },
    [draft.pendingSlots, draft.schedule, eventId, invalidateSlots, patchSchedule, sessionsByDate],
  );

  const handleAddSession = async (
    target: { scope: ScheduleApplyScope; dateKey?: string },
    input: SessionDraftInput,
  ): Promise<boolean> => {
    setActionError(null);
    const dates = draft.schedule.selectedDates;
    if (dates.length === 0) return false;

    if (target.scope === 'selected_date' || dates.length === 1) {
      const day = target.dateKey || dates[0];
      const existingOnDay = sessionsByDate[day] ?? [];
      // Single session mode allows at most 1 session per date
      if (draft.schedule.sessionMode === 'single' && existingOnDay.length >= 1) {
        setActionError(
          `Only one session is allowed per date in Single session mode. Edit or remove the existing session on ${formatLongDate(day)}.`,
        );
        return false;
      }

      setBusy(true);
      try {
        const nextPending = await createOneSession(day, input, '');
        if (nextPending) {
          patchSchedule(draft.schedule, nextPending);
        } else {
          invalidateSlots();
        }
        return true;
      } catch (err) {
        setActionError(err instanceof ApiError ? err.message : 'Could not add session.');
        return false;
      } finally {
        setBusy(false);
      }
    }

    // Repeat across all selected dates
    const datesWithExisting = dates.filter((d) => (sessionsByDate[d] ?? []).length > 0);
    if (datesWithExisting.length > 0) {
      // Single session mode replaces per-date single slots upon confirmation;
      // Multiple session mode asks Append vs Replace vs Cancel
      setDialog({
        kind: 'repeat_conflict',
        input,
        datesWithExisting,
      });
      return false;
    }

    return executeAddRepeated('append', input);
  };

  // ── Edit one session in place (isolated to that date — Case 7) ────────────
  const handleUpdateSession = async (
    session: NormalizedSession,
    input: SessionDraftInput,
  ): Promise<boolean> => {
    setActionError(null);
    setBusy(true);
    try {
      const startsAtLocal = joinDateTime(session.eventDate, input.startTime);
      const endsAtLocal = endDateTimeFor(session.eventDate, input.startTime, input.endTime);

      if (session.source === 'pending') {
        const nextPending = draft.pendingSlots.map((p) =>
          p.tempId === session.id
            ? {
                ...p,
                label: input.label.trim(),
                startsAt: startsAtLocal,
                endsAt: endsAtLocal,
                eventDate: session.eventDate,
                // Clear template link because this date was edited individually
                templateId: '',
              }
            : p,
        );
        patchSchedule(draft.schedule, nextPending);
        return true;
      }

      if (eventId) {
        await updateSlot(eventId, session.id, {
          label: input.label.trim(),
          starts_at: new Date(startsAtLocal).toISOString(),
          ends_at: new Date(endsAtLocal).toISOString(),
          event_date: session.eventDate,
          template_id: '',
        });
        invalidateSlots();
      }
      return true;
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not update session.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSession = async (session: NormalizedSession) => {
    setActionError(null);
    setBusy(true);
    try {
      await deleteSessionsList([session]);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Could not remove session — ticket tiers may already reference it. Try "Stop selling" instead.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSessionActive = async (session: NormalizedSession) => {
    if (!eventId || session.source !== 'server') return;
    setActionError(null);
    setBusy(true);
    try {
      await updateSlot(eventId, session.id, { is_active: !session.isActive });
      invalidateSlots();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Could not update session state.');
    } finally {
      setBusy(false);
    }
  };

  // Helper to clone one source date's sessions to all selected dates (Case 4 & explicit request)
  const applySourceDateToAllDates = async (sourceDate: string) => {
    const sourceSessions = (sessionsByDate[sourceDate] ?? []).filter((s) => s.isActive);
    if (sourceSessions.length === 0) return;
    const tpl = newTemplateId();
    setActionError(null);
    setBusy(true);
    try {
      const otherDates = draft.schedule.selectedDates.filter((d) => d !== sourceDate);
      const toRemove = otherDates.flatMap((d) => sessionsByDate[d] ?? []);
      const pendingRm = new Set(toRemove.filter((s) => s.source === 'pending').map((s) => s.id));
      const workingPending = draft.pendingSlots.filter((p) => !pendingRm.has(p.tempId));
      if (eventId) {
        for (const s of toRemove) {
          if (s.source === 'server') {
            await removeSlot(eventId, s.id);
          }
        }
      }

      for (const day of otherDates) {
        for (const src of sourceSessions) {
          if (!eventId) {
            workingPending.push({
              tempId: tempId(),
              startsAt: joinDateTime(day, src.startTime),
              endsAt: endDateTimeFor(day, src.startTime, src.endTime),
              label: src.label,
              eventDate: day,
              templateId: tpl,
            });
          } else {
            await addSlot(eventId, {
              starts_at: new Date(joinDateTime(day, src.startTime)).toISOString(),
              ends_at: new Date(endDateTimeFor(day, src.startTime, src.endTime)).toISOString(),
              label: src.label,
              event_date: day,
              template_id: tpl,
            });
          }
        }
      }

      const nextSchedule: DraftSchedule = { ...draft.schedule, arrangementMode: 'repeat' };
      if (!eventId) {
        patchSchedule(nextSchedule, workingPending);
      } else {
        patchSchedule(nextSchedule);
        invalidateSlots();
      }
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Could not repeat schedule across dates.',
      );
    } finally {
      setBusy(false);
    }
  };

  const datesError = issues.find(
    (i) => i.step === 'schedule' && i.field === 'selectedDates',
  )?.message;
  const sessionsError = issues.find(
    (i) =>
      i.step === 'schedule' &&
      (i.field.startsWith('sessions.') || i.field === 'startsAt' || i.field === 'endsAt'),
  )?.message;

  return (
    <div className="space-y-6">
      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-border bg-muted p-3 text-body-sm text-foreground"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">{actionError}</span>
        </div>
      ) : null}

      <ScheduleDateSelector
        schedule={draft.schedule}
        sessionsByDate={sessionsByDate}
        error={datesError}
        onDurationChange={handleDurationChange}
        onRecurrenceChange={handleRecurrenceChange}
        onPeriodChange={handlePeriodChange}
        onToggleDate={handleToggleDate}
        onRemoveDate={handleRemoveDate}
      />

      <ScheduleSessionsSection
        schedule={draft.schedule}
        sessions={sessions}
        sessionsByDate={sessionsByDate}
        busy={busy || slotsQuery.isFetching}
        error={sessionsError}
        onSessionModeChange={handleSessionModeChange}
        onArrangementChange={handleArrangementChange}
        onSaveSingleSession={handleSaveSingleSession}
        onAddSession={handleAddSession}
        onUpdateSession={handleUpdateSession}
        onDeleteSession={handleDeleteSession}
        onToggleSessionActive={handleToggleSessionActive}
        onApplyDateToAll={(sourceDate) => {
          setDialog({ kind: 'apply_date_to_all', sourceDate });
        }}
      />

      {/* ── Edge-case & Conflict Confirmation Modals ─────────────────────────── */}
      <Modal
        open={dialog.kind !== 'none'}
        onOpenChange={(open) => {
          if (!open) setDialog({ kind: 'none' });
        }}
      >
        <ModalContent>
          {dialog.kind === 'to_one_day' ? (
            <>
              <ModalHeader>
                <ModalTitle>Keep one event date</ModalTitle>
                <ModalDescription>
                  Switching to One day removes the other selected dates and their configured
                  sessions. Choose which date to keep.
                </ModalDescription>
              </ModalHeader>
              <RadioGroup value={keepOneDay} onValueChange={setKeepOneDay} className="py-2">
                {dialog.candidateDates.map((d) => {
                  const count = (sessionsByDate[d] ?? []).length;
                  return (
                    <label
                      key={d}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-3 text-body-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <RadioGroupItem value={d} />
                        <span className="font-medium">{formatLongDate(d)}</span>
                      </div>
                      <span className="text-caption text-muted-foreground">
                        {count} {count === 1 ? 'session' : 'sessions'}
                      </span>
                    </label>
                  );
                })}
              </RadioGroup>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={async () => {
                    const dropDates = dialog.candidateDates.filter((d) => d !== keepOneDay);
                    const toRemove = dropDates.flatMap((d) => sessionsByDate[d] ?? []);
                    setBusy(true);
                    try {
                      await deleteSessionsList(toRemove);
                      patchSchedule({
                        ...draft.schedule,
                        durationType: 'one_day',
                        recurrenceMode: 'specific',
                        selectedDates: keepOneDay ? [keepOneDay] : [],
                      });
                      setDialog({ kind: 'none' });
                    } catch (err) {
                      setActionError(
                        err instanceof ApiError
                          ? err.message
                          : 'Could not remove sessions on dropped dates.',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Keep selected date
                </Button>
              </ModalFooter>
            </>
          ) : null}

          {dialog.kind === 'to_single_session' ? (
            <>
              <ModalHeader>
                <ModalTitle>Choose one session to keep</ModalTitle>
                <ModalDescription>
                  Single session mode allows one session per date. Select which session to retain on
                  each date below; the others will be removed.
                </ModalDescription>
              </ModalHeader>
              <div className="max-h-72 space-y-4 overflow-y-auto py-2">
                {dialog.multiDates.map((d) => (
                  <div key={d} className="space-y-2">
                    <p className="text-caption font-semibold text-foreground">
                      {formatLongDate(d)}
                    </p>
                    <RadioGroup
                      value={keepSessionByDate[d] ?? ''}
                      onValueChange={(val) =>
                        setKeepSessionByDate((prev) => ({ ...prev, [d]: val }))
                      }
                    >
                      {(sessionsByDate[d] ?? []).map((s) => (
                        <label
                          key={s.id}
                          className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-border p-2.5 text-body-sm"
                        >
                          <RadioGroupItem value={s.id} />
                          <span>
                            {s.label || 'Untitled session'} ({formatTime12h(s.startTime)} –{' '}
                            {formatTime12h(s.endTime)})
                          </span>
                        </label>
                      ))}
                    </RadioGroup>
                  </div>
                ))}
              </div>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const toRemove = dialog.multiDates.flatMap((d) =>
                      (sessionsByDate[d] ?? []).filter((s) => s.id !== keepSessionByDate[d]),
                    );
                    setBusy(true);
                    try {
                      await deleteSessionsList(toRemove);
                      patchSchedule({ ...draft.schedule, sessionMode: 'single' });
                      setDialog({ kind: 'none' });
                    } catch (err) {
                      setActionError(
                        err instanceof ApiError ? err.message : 'Could not remove extra sessions.',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Keep selected sessions
                </Button>
              </ModalFooter>
            </>
          ) : null}

          {dialog.kind === 'remove_date' ? (
            <>
              <ModalHeader>
                <ModalTitle>Remove date and sessions?</ModalTitle>
                <ModalDescription>
                  Removing {formatLongDate(dialog.dateKey)} will also delete its{' '}
                  {dialog.sessionCount}{' '}
                  {dialog.sessionCount === 1 ? 'configured session' : 'configured sessions'}.
                </ModalDescription>
              </ModalHeader>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={async () => {
                    const day = dialog.dateKey;
                    const toRemove = sessionsByDate[day] ?? [];
                    setBusy(true);
                    try {
                      await deleteSessionsList(toRemove);
                      patchSchedule({
                        ...draft.schedule,
                        selectedDates: draft.schedule.selectedDates.filter((d) => d !== day),
                      });
                      setDialog({ kind: 'none' });
                    } catch (err) {
                      setActionError(
                        err instanceof ApiError
                          ? err.message
                          : 'Could not remove sessions for this date.',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Remove date
                </Button>
              </ModalFooter>
            </>
          ) : null}

          {dialog.kind === 'recurrence_drop' ? (
            <>
              <ModalHeader>
                <ModalTitle>Some excluded dates have sessions</ModalTitle>
                <ModalDescription>
                  Changing to this date range excludes{' '}
                  {dialog.droppedDatesWithSessions.map(formatLongDate).join(', ')}, which already
                  have configured sessions. Keep them or remove those dates?
                </ModalDescription>
              </ModalHeader>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const merged = sortUniqueDates([
                      ...dialog.generatedDates,
                      ...dialog.droppedDatesWithSessions,
                    ]);
                    patchSchedule({
                      ...draft.schedule,
                      recurrenceMode: dialog.nextMode,
                      selectedDates: merged,
                    });
                    setDialog({ kind: 'none' });
                  }}
                >
                  Keep dates with sessions
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={async () => {
                    const toRemove = dialog.droppedDatesWithSessions.flatMap(
                      (d) => sessionsByDate[d] ?? [],
                    );
                    setBusy(true);
                    try {
                      await deleteSessionsList(toRemove);
                      patchSchedule({
                        ...draft.schedule,
                        recurrenceMode: dialog.nextMode,
                        selectedDates: sortUniqueDates(dialog.generatedDates),
                      });
                      setDialog({ kind: 'none' });
                    } catch (err) {
                      setActionError(
                        err instanceof ApiError
                          ? err.message
                          : 'Could not remove sessions on excluded dates.',
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Remove dropped dates
                </Button>
              </ModalFooter>
            </>
          ) : null}

          {dialog.kind === 'repeat_conflict' ? (
            <>
              <ModalHeader>
                <ModalTitle>Existing sessions found</ModalTitle>
                <ModalDescription>
                  {dialog.datesWithExisting.length === 1
                    ? `${formatLongDate(dialog.datesWithExisting[0])} already has`
                    : `${dialog.datesWithExisting.length} selected dates already have`}{' '}
                  configured sessions. How would you like to apply &ldquo;{dialog.input.label}
                  &rdquo;?
                </ModalDescription>
              </ModalHeader>
              <div className="space-y-2 text-caption text-muted-foreground">
                {draft.schedule.sessionMode === 'multiple' ? (
                  <p>
                    <strong className="text-foreground">Append:</strong> Adds this session alongside
                    existing sessions on every selected date.
                  </p>
                ) : null}
                <p>
                  <strong className="text-foreground">Replace:</strong> Removes existing sessions on
                  every selected date and sets this session across all dates.
                </p>
              </div>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                {draft.schedule.sessionMode === 'multiple' ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await executeAddRepeated('append', dialog.input);
                      if (ok) setDialog({ kind: 'none' });
                    }}
                  >
                    Append to all dates
                  </Button>
                ) : null}
                <Button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await executeAddRepeated('replace', dialog.input);
                    if (ok) setDialog({ kind: 'none' });
                  }}
                >
                  Replace existing sessions
                </Button>
              </ModalFooter>
            </>
          ) : null}

          {dialog.kind === 'custom_to_repeat' ? (
            <>
              <ModalHeader>
                <ModalTitle>Switch to repeated schedule?</ModalTitle>
                <ModalDescription>
                  You already have sessions configured on some dates. Choose a date whose schedule
                  should be repeated across all selected dates, or switch without overwriting.
                </ModalDescription>
              </ModalHeader>
              <RadioGroup
                value={repeatSourceDate}
                onValueChange={setRepeatSourceDate}
                className="py-2"
              >
                {dialog.datesWithSessions.map((d) => {
                  const count = (sessionsByDate[d] ?? []).length;
                  return (
                    <label
                      key={d}
                      className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border p-3 text-body-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <RadioGroupItem value={d} />
                        <span className="font-medium">{formatLongDate(d)}</span>
                      </div>
                      <span className="text-caption text-muted-foreground">
                        {count} {count === 1 ? 'session' : 'sessions'}
                      </span>
                    </label>
                  );
                })}
              </RadioGroup>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    patchSchedule({ ...draft.schedule, arrangementMode: 'repeat' });
                    setDialog({ kind: 'none' });
                  }}
                >
                  Keep as-is & switch
                </Button>
                <Button
                  type="button"
                  disabled={busy || !repeatSourceDate}
                  onClick={async () => {
                    await applySourceDateToAllDates(repeatSourceDate);
                    setDialog({ kind: 'none' });
                  }}
                >
                  Apply to all dates
                </Button>
              </ModalFooter>
            </>
          ) : null}

          {dialog.kind === 'apply_date_to_all' ? (
            <>
              <ModalHeader>
                <ModalTitle>Apply {formatLongDate(dialog.sourceDate)} to all dates?</ModalTitle>
                <ModalDescription>
                  This will replace the sessions on every other selected date with a copy of{' '}
                  {formatLongDate(dialog.sourceDate)}&rsquo;s sessions. You can still edit any date
                  individually afterwards.
                </ModalDescription>
              </ModalHeader>
              <ModalFooter>
                <Button type="button" variant="ghost" onClick={() => setDialog({ kind: 'none' })}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await applySourceDateToAllDates(dialog.sourceDate);
                    setDialog({ kind: 'none' });
                  }}
                >
                  Apply to all dates
                </Button>
              </ModalFooter>
            </>
          ) : null}
        </ModalContent>
      </Modal>
    </div>
  );
}
