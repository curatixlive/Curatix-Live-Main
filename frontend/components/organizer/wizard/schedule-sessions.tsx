'use client';

import * as React from 'react';
import {
  ChevronDown,
  ChevronUp,
  CopyCheck,
  Pencil,
  Plus,
  Repeat,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui';
import {
  datesAreInRepeatedSync,
  formatLongDate,
  formatShortDate,
  formatTime12h,
  validateSessionInputs,
  type DraftSchedule,
  type NormalizedSession,
  type ScheduleApplyScope,
  type ScheduleArrangementMode,
  type ScheduleSessionMode,
  type SessionFormErrors,
} from '@/lib/organizer/wizard/schedule';
import { cn } from '@/lib/utils/cn';

export type SessionDraftInput = {
  label: string;
  startTime: string;
  endTime: string;
};

export function ScheduleSessionsSection({
  schedule,
  sessions,
  sessionsByDate,
  busy,
  error,
  onSessionModeChange,
  onArrangementChange,
  onSaveSingleSession,
  onAddSession,
  onUpdateSession,
  onDeleteSession,
  onToggleSessionActive,
  onApplyDateToAll,
}: {
  schedule: DraftSchedule;
  sessions: readonly NormalizedSession[];
  sessionsByDate: Record<string, NormalizedSession[]>;
  busy: boolean;
  error?: string;
  onSessionModeChange: (next: ScheduleSessionMode) => void;
  onArrangementChange: (next: ScheduleArrangementMode) => void;
  /** Scenario A: save/update the single session for the lone selected date. */
  onSaveSingleSession: (
    dateKey: string,
    input: SessionDraftInput,
    existing?: NormalizedSession,
  ) => Promise<void> | void;
  /** Add session(s) for one date or repeat across all selected dates (triggers conflict prompt if needed). */
  onAddSession: (
    target: { scope: ScheduleApplyScope; dateKey?: string },
    input: SessionDraftInput,
  ) => Promise<boolean>;
  /** Update one specific session in place (isolated to that date). */
  onUpdateSession: (session: NormalizedSession, input: SessionDraftInput) => Promise<boolean>;
  /** Remove one specific session (respecting slot_in_use). */
  onDeleteSession: (session: NormalizedSession) => Promise<void> | void;
  /** Switch an in-use server session on/off. */
  onToggleSessionActive: (session: NormalizedSession) => Promise<void> | void;
  /** Explicitly repeat one date's sessions across all selected dates. */
  onApplyDateToAll?: (sourceDate: string) => Promise<void> | void;
}) {
  const dates = schedule.selectedDates;
  const hasMultipleDates = schedule.durationType === 'several_days' && dates.length > 1;
  const isOneDaySingle = schedule.durationType === 'one_day' && schedule.sessionMode === 'single';
  const showRepeatCustomCards = hasMultipleDates;

  const isRepeatedSynced = React.useMemo(
    () =>
      schedule.arrangementMode === 'repeat' &&
      dates.length > 1 &&
      datesAreInRepeatedSync(dates, sessions),
    [schedule.arrangementMode, dates, sessions],
  );

  // Builder form state (used in B, C-repeat, D)
  const [name, setName] = React.useState('');
  const [startTime, setStartTime] = React.useState('');
  const [endTime, setEndTime] = React.useState('');
  const [applyScope, setApplyScope] = React.useState<ScheduleApplyScope>('repeat_all');
  const [targetDate, setTargetDate] = React.useState<string>(() => dates[0] ?? '');
  const [builderErrors, setBuilderErrors] = React.useState<SessionFormErrors | null>(null);
  const [submittingBuilder, setSubmittingBuilder] = React.useState(false);

  React.useEffect(() => {
    if (!dates.length) {
      setTargetDate('');
      return;
    }
    if (!dates.includes(targetDate)) {
      setTargetDate(dates[0]);
    }
  }, [dates, targetDate]);

  // Expandable date card state
  const [expandedDates, setExpandedDates] = React.useState<Record<string, boolean>>({});
  React.useEffect(() => {
    setExpandedDates((prev) => {
      const next = { ...prev };
      for (const d of dates) {
        if (next[d] === undefined) next[d] = true;
      }
      return next;
    });
  }, [dates]);

  // Inline session editing state (keyed by session.id)
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editValues, setEditValues] = React.useState<SessionDraftInput>({
    label: '',
    startTime: '',
    endTime: '',
  });
  const [editErrors, setEditErrors] = React.useState<SessionFormErrors | null>(null);

  // Inline per-date "Add session" state (inside Daily Session Schedule cards)
  const [inlineAddDate, setInlineAddDate] = React.useState<string | null>(null);
  const [inlineValues, setInlineValues] = React.useState<SessionDraftInput>({
    label: '',
    startTime: '',
    endTime: '',
  });
  const [inlineErrors, setInlineErrors] = React.useState<SessionFormErrors | null>(null);

  const handleBuilderSubmit = async () => {
    const resolvedScope: ScheduleApplyScope = hasMultipleDates
      ? schedule.sessionMode === 'single' && schedule.arrangementMode === 'repeat'
        ? 'repeat_all'
        : applyScope
      : 'selected_date';
    const resolvedDate = resolvedScope === 'selected_date' ? targetDate || dates[0] : undefined;

    const existingTarget =
      resolvedScope === 'selected_date' && resolvedDate ? (sessionsByDate[resolvedDate] ?? []) : [];

    const errs = validateSessionInputs(
      { label: name, startTime, endTime },
      schedule.sessionMode === 'multiple' ? existingTarget : [],
    );
    if (errs) {
      setBuilderErrors(errs);
      return;
    }
    setBuilderErrors(null);
    setSubmittingBuilder(true);
    try {
      const ok = await onAddSession(
        { scope: resolvedScope, dateKey: resolvedDate },
        { label: name.trim(), startTime, endTime },
      );
      if (ok) {
        setName('');
        setStartTime('');
        setEndTime('');
      }
    } finally {
      setSubmittingBuilder(false);
    }
  };

  const totalConfigured = sessions.filter((s) => s.isActive && dates.includes(s.eventDate)).length;

  return (
    <div className="space-y-6">
      {/* 3. How many sessions per date? */}
      <div className="space-y-2.5">
        <Label htmlFor="schedule-session-mode" className="text-body-sm font-semibold">
          3. How many sessions per date?
        </Label>
        <SegmentedControl
          aria-label="How many sessions per date"
          size="lg"
          value={schedule.sessionMode}
          onValueChange={onSessionModeChange}
          options={[
            { value: 'single', label: 'Single session' },
            { value: 'multiple', label: 'Multiple sessions' },
          ]}
          className="w-full"
        />
      </div>

      {dates.length === 0 ? (
        <div
          className={cn(
            'rounded-2xl border bg-sunken/70 p-4 text-body-sm text-muted-foreground',
            error ? 'border-destructive text-destructive' : 'border-border',
          )}
          data-invalid={error ? 'true' : undefined}
        >
          {error || 'Select at least one event date above to configure your sessions.'}
        </div>
      ) : isOneDaySingle ? (
        /* SCENARIO A — ONE DAY + SINGLE SESSION: simple configuration form ONLY */
        <ScenarioASingleForm
          dateKey={dates[0]}
          existing={(sessionsByDate[dates[0]] ?? [])[0]}
          busy={busy}
          validationError={error}
          onSave={onSaveSingleSession}
        />
      ) : (
        /* SCENARIOS B, C, D */
        <div className="space-y-6">
          {/* Arrangement cards for Several days (Single or Multiple) */}
          {showRepeatCustomCards ? (
            <div className="space-y-2.5">
              <h4 className="text-body-sm font-semibold text-foreground">Session arrangement</h4>
              <div
                role="radiogroup"
                aria-label="Session arrangement"
                className="grid gap-3 sm:grid-cols-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={schedule.arrangementMode === 'repeat'}
                  onClick={() => onArrangementChange('repeat')}
                  className={cn(
                    'flex items-start gap-3 rounded-2xl border p-4 text-left transition',
                    schedule.arrangementMode === 'repeat'
                      ? 'bg-primary/8 border-primary ring-1 ring-primary'
                      : 'border-border bg-surface hover:border-border-strong',
                  )}
                >
                  <Repeat className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div className="min-w-0">
                    <span className="block text-body-sm font-semibold text-foreground">
                      {schedule.sessionMode === 'single'
                        ? 'Same session for all dates'
                        : 'Repeat same sessions'}
                    </span>
                    <span className="mt-1 block text-caption text-muted-foreground">
                      {schedule.sessionMode === 'single'
                        ? 'Create the session once and apply the same session name and timings to all selected dates.'
                        : 'Create sessions once and apply the same timings to all selected dates. Edit any date individually afterwards.'}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={schedule.arrangementMode === 'custom'}
                  onClick={() => onArrangementChange('custom')}
                  className={cn(
                    'flex items-start gap-3 rounded-2xl border p-4 text-left transition',
                    schedule.arrangementMode === 'custom'
                      ? 'bg-primary/8 border-primary ring-1 ring-primary'
                      : 'border-border bg-surface hover:border-border-strong',
                  )}
                >
                  <SlidersHorizontal className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                  <div className="min-w-0">
                    <span className="block text-body-sm font-semibold text-foreground">
                      Customise each date
                    </span>
                    <span className="mt-1 block text-caption text-muted-foreground">
                      {schedule.sessionMode === 'single'
                        ? 'Set different session names and timings for each selected date.'
                        : 'Set different sessions and timings for each selected date.'}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          ) : null}

          {/* Configure Sessions Builder:
              - Shown in Scenario B (One day + Multiple)
              - Shown in Scenario D (Several days + Multiple)
              - Shown in Scenario C when "Same session for all dates" (repeat) is chosen */}
          {(schedule.sessionMode === 'multiple' ||
            (schedule.durationType === 'several_days' &&
              schedule.sessionMode === 'single' &&
              schedule.arrangementMode === 'repeat')) && (
            <div className="rounded-2xl border border-border bg-surface p-3 shadow-sm sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h4 className="text-body-sm font-semibold text-foreground">
                    4. Configure sessions
                  </h4>
                  <p className="mt-0.5 text-caption text-muted-foreground">
                    Choose whether each date has one session or multiple sessions.
                  </p>
                </div>
                <Badge variant="success">Active</Badge>
              </div>

              <p className="mt-3 text-caption font-medium text-muted-foreground">
                {schedule.sessionMode === 'multiple'
                  ? 'Multiple sessions selected'
                  : 'Same session for all selected dates'}
              </p>

              <div className="mt-4 space-y-4">
                <div className="space-y-3">
                  <p className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                    Session setup
                  </p>
                  <div className="min-w-0 space-y-1.5">
                    <Label htmlFor="builder-session-name">Session name</Label>
                    <Input
                      id="builder-session-name"
                      placeholder="e.g. Workshop"
                      value={name}
                      maxLength={80}
                      aria-invalid={Boolean(builderErrors?.label)}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (builderErrors) setBuilderErrors(null);
                      }}
                    />
                    {builderErrors?.label ? (
                      <p className="text-caption text-destructive">{builderErrors.label}</p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="builder-start-time">Start time</Label>
                      <Input
                        id="builder-start-time"
                        type="time"
                        value={startTime}
                        aria-invalid={Boolean(builderErrors?.startTime)}
                        onChange={(e) => {
                          setStartTime(e.target.value);
                          if (builderErrors) setBuilderErrors(null);
                        }}
                      />
                      {builderErrors?.startTime ? (
                        <p className="text-caption text-destructive">{builderErrors.startTime}</p>
                      ) : null}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <Label htmlFor="builder-end-time">End time</Label>
                      <Input
                        id="builder-end-time"
                        type="time"
                        value={endTime}
                        aria-invalid={Boolean(builderErrors?.endTime)}
                        onChange={(e) => {
                          setEndTime(e.target.value);
                          if (builderErrors) setBuilderErrors(null);
                        }}
                      />
                      {builderErrors?.endTime ? (
                        <p className="text-caption text-destructive">{builderErrors.endTime}</p>
                      ) : null}
                    </div>
                  </div>

                  {builderErrors?.duplicate ? (
                    <p className="text-caption text-destructive">{builderErrors.duplicate}</p>
                  ) : null}
                </div>

                {/* Apply session to */}
                <div className="space-y-2.5 border-t border-border/60 pt-3.5">
                  <p className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">
                    Apply session to
                  </p>
                  {!hasMultipleDates ? (
                    <p className="text-caption text-muted-foreground">
                      This session will be added to your selected event date (
                      {formatLongDate(dates[0])}).
                    </p>
                  ) : schedule.sessionMode === 'single' ? (
                    <p className="text-caption text-muted-foreground">
                      Applies this single session to all {dates.length} selected dates. Edit any
                      date individually below afterwards.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      <RadioGroup
                        value={applyScope}
                        onValueChange={(value) => setApplyScope(value as ScheduleApplyScope)}
                      >
                        <label
                          htmlFor="apply-repeat-all"
                          className="flex cursor-pointer items-center gap-2.5 text-body-sm"
                        >
                          <RadioGroupItem id="apply-repeat-all" value="repeat_all" />
                          <span>Repeat this session across all selected dates.</span>
                        </label>
                        <label
                          htmlFor="apply-selected-date"
                          className="flex cursor-pointer items-center gap-2.5 text-body-sm"
                        >
                          <RadioGroupItem id="apply-selected-date" value="selected_date" />
                          <span>Only the selected date.</span>
                        </label>
                      </RadioGroup>

                      {applyScope === 'selected_date' ? (
                        <div className="space-y-1.5 pl-7">
                          <Label htmlFor="apply-target-date" className="text-caption">
                            Selected date for individual setup
                          </Label>
                          <Select value={targetDate} onValueChange={setTargetDate}>
                            <SelectTrigger id="apply-target-date" className="w-full">
                              <SelectValue placeholder="Choose a date" />
                            </SelectTrigger>
                            <SelectContent>
                              {dates.map((d) => (
                                <SelectItem key={d} value={d}>
                                  {formatLongDate(d)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                <Button
                  type="button"
                  onClick={handleBuilderSubmit}
                  disabled={busy || submittingBuilder}
                  loading={submittingBuilder}
                  leftIcon={<Plus className="size-4" aria-hidden />}
                  className="w-full"
                >
                  {schedule.sessionMode === 'single' && hasMultipleDates
                    ? 'Apply to all selected dates'
                    : 'Add session'}
                </Button>
              </div>
            </div>
          )}

          {/* Daily Session Schedule */}
          <div className="space-y-3" data-invalid={error ? 'true' : undefined}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-body-sm font-semibold text-foreground">
                  Daily session schedule
                </h4>
                <p className="text-caption text-muted-foreground">Selected event dates</p>
              </div>
              <Badge variant="default">
                {dates.length} {dates.length === 1 ? 'day' : 'days'}
              </Badge>
            </div>

            {error ? (
              <p className="text-caption font-medium text-foreground" role="alert">
                {error}
              </p>
            ) : null}

            <div className="space-y-3">
              {dates.map((dateKey) => {
                const dateSessions = sessionsByDate[dateKey] ?? [];
                const activeCount = dateSessions.filter((s) => s.isActive).length;
                const expanded = expandedDates[dateKey] ?? true;
                const canAddInline = schedule.sessionMode === 'multiple' || activeCount === 0;
                const missingThisDate = activeCount === 0;

                return (
                  <div
                    key={dateKey}
                    className={cn(
                      'overflow-hidden rounded-2xl border bg-surface transition',
                      missingThisDate && error ? 'border-destructive' : 'border-border',
                    )}
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() =>
                        setExpandedDates((prev) => ({ ...prev, [dateKey]: !expanded }))
                      }
                      className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-sunken/50"
                    >
                      <div className="min-w-0">
                        <span className="block text-body-sm font-semibold text-foreground">
                          {formatLongDate(dateKey)}
                        </span>
                        {dates.length > 1 && schedule.arrangementMode === 'repeat' ? (
                          <span className="mt-0.5 inline-flex items-center gap-1 text-caption text-muted-foreground">
                            {isRepeatedSynced
                              ? 'Uses repeated schedule · edit independently below'
                              : dateSessions.length > 0
                                ? 'Edited independently'
                                : 'No sessions configured yet'}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge variant={activeCount > 0 ? 'outline' : 'warning'}>
                          {dateSessions.length} {dateSessions.length === 1 ? 'session' : 'sessions'}
                        </Badge>
                        {expanded ? (
                          <ChevronUp className="size-4 text-muted-foreground" aria-hidden />
                        ) : (
                          <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
                        )}
                      </div>
                    </button>

                    {expanded ? (
                      <div className="space-y-3 border-t border-border/60 p-4">
                        {dateSessions.length === 0 ? (
                          <p className="text-caption text-muted-foreground">
                            No sessions added for {formatShortDate(dateKey)} yet.
                          </p>
                        ) : (
                          <ul className="space-y-2.5">
                            {dateSessions.map((session, idx) => {
                              const isEditing = editingId === session.id;
                              return (
                                <li
                                  key={session.id}
                                  className={cn(
                                    'rounded-xl border border-border bg-sunken/40 p-3',
                                    !session.isActive && 'opacity-65',
                                  )}
                                >
                                  {isEditing ? (
                                    <div className="space-y-3">
                                      <div className="min-w-0 space-y-1">
                                        <Label
                                          htmlFor={`edit-name-${session.id}`}
                                          className="text-caption"
                                        >
                                          Session name
                                        </Label>
                                        <Input
                                          id={`edit-name-${session.id}`}
                                          value={editValues.label}
                                          maxLength={80}
                                          onChange={(e) => {
                                            setEditValues((v) => ({ ...v, label: e.target.value }));
                                            setEditErrors(null);
                                          }}
                                        />
                                        {editErrors?.label ? (
                                          <p className="text-caption text-destructive">
                                            {editErrors.label}
                                          </p>
                                        ) : null}
                                      </div>
                                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                        <div className="min-w-0 space-y-1">
                                          <Label
                                            htmlFor={`edit-start-${session.id}`}
                                            className="text-caption"
                                          >
                                            Starts
                                          </Label>
                                          <Input
                                            id={`edit-start-${session.id}`}
                                            type="time"
                                            value={editValues.startTime}
                                            onChange={(e) => {
                                              setEditValues((v) => ({
                                                ...v,
                                                startTime: e.target.value,
                                              }));
                                              setEditErrors(null);
                                            }}
                                          />
                                          {editErrors?.startTime ? (
                                            <p className="text-caption text-destructive">
                                              {editErrors.startTime}
                                            </p>
                                          ) : null}
                                        </div>
                                        <div className="min-w-0 space-y-1">
                                          <Label
                                            htmlFor={`edit-end-${session.id}`}
                                            className="text-caption"
                                          >
                                            Ends
                                          </Label>
                                          <Input
                                            id={`edit-end-${session.id}`}
                                            type="time"
                                            value={editValues.endTime}
                                            onChange={(e) => {
                                              setEditValues((v) => ({
                                                ...v,
                                                endTime: e.target.value,
                                              }));
                                              setEditErrors(null);
                                            }}
                                          />
                                          {editErrors?.endTime ? (
                                            <p className="text-caption text-destructive">
                                              {editErrors.endTime}
                                            </p>
                                          ) : null}
                                        </div>
                                      </div>
                                      {editErrors?.duplicate ? (
                                        <p className="text-caption text-destructive">
                                          {editErrors.duplicate}
                                        </p>
                                      ) : null}
                                      <div className="flex flex-wrap justify-end gap-2">
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          onClick={() => {
                                            setEditingId(null);
                                            setEditErrors(null);
                                          }}
                                        >
                                          Cancel
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          disabled={busy}
                                          onClick={async () => {
                                            const errs = validateSessionInputs(
                                              editValues,
                                              dateSessions,
                                              session.id,
                                            );
                                            if (errs) {
                                              setEditErrors(errs);
                                              return;
                                            }
                                            const ok = await onUpdateSession(session, {
                                              label: editValues.label.trim(),
                                              startTime: editValues.startTime,
                                              endTime: editValues.endTime,
                                            });
                                            if (ok) {
                                              setEditingId(null);
                                              setEditErrors(null);
                                            }
                                          }}
                                        >
                                          Save session
                                        </Button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="text-caption font-semibold text-muted-foreground">
                                            Session {idx + 1}
                                          </span>
                                          {!session.isActive ? (
                                            <Badge variant="outline">Paused</Badge>
                                          ) : null}
                                        </div>
                                        <p className="text-body-sm font-semibold text-foreground">
                                          {session.label || 'Untitled session'}
                                        </p>
                                        <p className="text-caption tabular-nums text-muted-foreground">
                                          Starts: {formatTime12h(session.startTime)} · Ends:{' '}
                                          {formatTime12h(session.endTime)}
                                        </p>
                                      </div>

                                      <div className="flex shrink-0 items-center gap-1">
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          disabled={busy}
                                          aria-label={`Edit ${session.label || `Session ${idx + 1}`} on ${formatShortDate(dateKey)}`}
                                          onClick={() => {
                                            setEditingId(session.id);
                                            setEditValues({
                                              label: session.label,
                                              startTime: session.startTime,
                                              endTime: session.endTime,
                                            });
                                            setEditErrors(null);
                                          }}
                                          leftIcon={<Pencil className="size-3.5" aria-hidden />}
                                        >
                                          Edit
                                        </Button>
                                        {session.source === 'server' ? (
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={busy}
                                            onClick={() => onToggleSessionActive(session)}
                                          >
                                            {session.isActive ? 'Stop selling' : 'Sell again'}
                                          </Button>
                                        ) : null}
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon"
                                          disabled={busy}
                                          aria-label={`Remove ${session.label || `Session ${idx + 1}`} on ${formatShortDate(dateKey)}`}
                                          onClick={() => onDeleteSession(session)}
                                          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                        >
                                          <Trash2 className="size-4" aria-hidden />
                                        </Button>
                                      </div>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        {/* Inline Add Session inside this date card */}
                        {inlineAddDate === dateKey ? (
                          <div className="space-y-3 rounded-xl border border-dashed border-border-strong bg-surface p-3">
                            <p className="text-caption font-semibold text-foreground">
                              Add session for {formatShortDate(dateKey)}
                            </p>
                            <div className="min-w-0 space-y-1">
                              <Label htmlFor={`inline-name-${dateKey}`} className="text-caption">
                                Session name
                              </Label>
                              <Input
                                id={`inline-name-${dateKey}`}
                                placeholder="e.g. Opening Keynote"
                                value={inlineValues.label}
                                maxLength={80}
                                onChange={(e) => {
                                  setInlineValues((v) => ({ ...v, label: e.target.value }));
                                  setInlineErrors(null);
                                }}
                              />
                              {inlineErrors?.label ? (
                                <p className="text-caption text-destructive">
                                  {inlineErrors.label}
                                </p>
                              ) : null}
                            </div>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div className="min-w-0 space-y-1">
                                <Label htmlFor={`inline-start-${dateKey}`} className="text-caption">
                                  Start time
                                </Label>
                                <Input
                                  id={`inline-start-${dateKey}`}
                                  type="time"
                                  value={inlineValues.startTime}
                                  onChange={(e) => {
                                    setInlineValues((v) => ({ ...v, startTime: e.target.value }));
                                    setInlineErrors(null);
                                  }}
                                />
                                {inlineErrors?.startTime ? (
                                  <p className="text-caption text-destructive">
                                    {inlineErrors.startTime}
                                  </p>
                                ) : null}
                              </div>
                              <div className="min-w-0 space-y-1">
                                <Label htmlFor={`inline-end-${dateKey}`} className="text-caption">
                                  End time
                                </Label>
                                <Input
                                  id={`inline-end-${dateKey}`}
                                  type="time"
                                  value={inlineValues.endTime}
                                  onChange={(e) => {
                                    setInlineValues((v) => ({ ...v, endTime: e.target.value }));
                                    setInlineErrors(null);
                                  }}
                                />
                                {inlineErrors?.endTime ? (
                                  <p className="text-caption text-destructive">
                                    {inlineErrors.endTime}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            {inlineErrors?.duplicate ? (
                              <p className="text-caption text-destructive">
                                {inlineErrors.duplicate}
                              </p>
                            ) : null}
                            <div className="flex flex-wrap justify-end gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setInlineAddDate(null);
                                  setInlineErrors(null);
                                }}
                              >
                                Cancel
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={busy}
                                onClick={async () => {
                                  const errs = validateSessionInputs(inlineValues, dateSessions);
                                  if (errs) {
                                    setInlineErrors(errs);
                                    return;
                                  }
                                  const ok = await onAddSession(
                                    { scope: 'selected_date', dateKey },
                                    {
                                      label: inlineValues.label.trim(),
                                      startTime: inlineValues.startTime,
                                      endTime: inlineValues.endTime,
                                    },
                                  );
                                  if (ok) {
                                    setInlineAddDate(null);
                                    setInlineValues({ label: '', startTime: '', endTime: '' });
                                    setInlineErrors(null);
                                  }
                                }}
                              >
                                Save session
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            {canAddInline ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                leftIcon={<Plus className="size-3.5" aria-hidden />}
                                onClick={() => {
                                  setInlineAddDate(dateKey);
                                  setInlineValues({ label: '', startTime: '', endTime: '' });
                                  setInlineErrors(null);
                                }}
                              >
                                Add session
                              </Button>
                            ) : (
                              <span />
                            )}
                            {hasMultipleDates && dateSessions.length > 0 && onApplyDateToAll ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                leftIcon={<CopyCheck className="size-3.5" aria-hidden />}
                                onClick={() => onApplyDateToAll(dateKey)}
                              >
                                Apply to all dates
                              </Button>
                            ) : null}
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Bottom totals bar matching reference */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-caption text-muted-foreground">
              <span>
                {dates.length} {dates.length === 1 ? 'day' : 'days'}
              </span>
              <span className="font-medium text-foreground">
                {totalConfigured} {totalConfigured === 1 ? 'session' : 'sessions'} configured
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Scenario A — One day + Single session: simple session configuration form.
 */
function ScenarioASingleForm({
  dateKey,
  existing,
  busy,
  validationError,
  onSave,
}: {
  dateKey: string;
  existing?: NormalizedSession;
  busy: boolean;
  validationError?: string;
  onSave: (
    dateKey: string,
    input: SessionDraftInput,
    existing?: NormalizedSession,
  ) => Promise<void> | void;
}) {
  const [label, setLabel] = React.useState(existing?.label ?? '');
  const [startTime, setStartTime] = React.useState(existing?.startTime ?? '');
  const [endTime, setEndTime] = React.useState(existing?.endTime ?? '');
  const [fieldErrors, setFieldErrors] = React.useState<SessionFormErrors | null>(null);
  const lastCommittedRef = React.useRef('');

  React.useEffect(() => {
    setLabel(existing?.label ?? '');
    setStartTime(existing?.startTime ?? '');
    setEndTime(existing?.endTime ?? '');
    lastCommittedRef.current = existing
      ? `${existing.id}|${dateKey}|${existing.label}|${existing.startTime}|${existing.endTime}`
      : '';
    // Keyed on the session's own fields, not the `existing` object: a parent
    // re-render hands over a new object each time and would reset what is being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.id, existing?.label, existing?.startTime, existing?.endTime, dateKey]);

  const commit = React.useCallback(
    (nextLabel: string, nextStart: string, nextEnd: string) => {
      const errs = validateSessionInputs({
        label: nextLabel,
        startTime: nextStart,
        endTime: nextEnd,
      });
      if (errs) {
        setFieldErrors(errs);
        return;
      }
      setFieldErrors(null);
      const sig = `${existing?.id ?? 'new'}|${dateKey}|${nextLabel.trim()}|${nextStart}|${nextEnd}`;
      if (sig === lastCommittedRef.current) return;
      lastCommittedRef.current = sig;
      void onSave(
        dateKey,
        { label: nextLabel.trim(), startTime: nextStart, endTime: nextEnd },
        existing,
      );
    },
    [dateKey, existing, onSave],
  );

  // Sync automatically after a short debounce once all three fields are valid.
  React.useEffect(() => {
    const trimmed = label.trim();
    if (!trimmed || !startTime || !endTime || endTime === startTime) return;
    const handle = window.setTimeout(() => {
      commit(label, startTime, endTime);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [label, startTime, endTime, commit]);

  const nameErr = fieldErrors?.label;
  const startErr = fieldErrors?.startTime;
  const endErr = fieldErrors?.endTime;
  const anyMissingError =
    validationError && (!label.trim() || !startTime || !endTime || endTime === startTime);

  return (
    <div
      className={cn(
        'rounded-2xl border bg-surface p-3 shadow-sm sm:p-5',
        anyMissingError ? 'border-destructive' : 'border-border',
      )}
      data-invalid={anyMissingError ? 'true' : undefined}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-body-sm font-semibold text-foreground">Configure session</h4>
          <p className="mt-0.5 text-caption text-muted-foreground">
            Session for {formatLongDate(dateKey)}
          </p>
        </div>
        {existing ? <Badge variant="success">Configured</Badge> : null}
      </div>

      <div className="mt-4 space-y-4">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="single-session-name">Session name</Label>
          <Input
            id="single-session-name"
            placeholder="e.g. Workshop"
            value={label}
            maxLength={80}
            aria-invalid={Boolean(nameErr || (validationError && !label.trim()))}
            onChange={(e) => {
              const v = e.target.value;
              setLabel(v);
              setFieldErrors(null);
            }}
            onBlur={() => {
              if (label.trim() || startTime || endTime) {
                commit(label, startTime, endTime);
              }
            }}
          />
          {nameErr ? <p className="text-caption text-destructive">{nameErr}</p> : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="single-session-start">Start time</Label>
            <Input
              id="single-session-start"
              type="time"
              value={startTime}
              aria-invalid={Boolean(startErr || (validationError && !startTime))}
              onChange={(e) => {
                setStartTime(e.target.value);
                setFieldErrors(null);
              }}
              onBlur={() => {
                if (label.trim() || startTime || endTime) {
                  commit(label, startTime, endTime);
                }
              }}
            />
            {startErr ? <p className="text-caption text-destructive">{startErr}</p> : null}
          </div>

          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="single-session-end">End time</Label>
            <Input
              id="single-session-end"
              type="time"
              value={endTime}
              aria-invalid={Boolean(
                endErr || (validationError && (!endTime || (startTime && endTime === startTime))),
              )}
              onChange={(e) => {
                setEndTime(e.target.value);
                setFieldErrors(null);
              }}
              onBlur={() => {
                if (label.trim() || startTime || endTime) {
                  commit(label, startTime, endTime);
                }
              }}
            />
            {endErr ? <p className="text-caption text-destructive">{endErr}</p> : null}
          </div>
        </div>

        {anyMissingError ? (
          <p className="text-caption font-medium text-foreground" role="alert">
            {validationError}
          </p>
        ) : null}

        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => commit(label, startTime, endTime)}
          >
            {existing ? 'Update session' : 'Save session'}
          </Button>
        </div>
      </div>
    </div>
  );
}
