'use client';

import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Copy,
  Crown,
  Gift,
  GripVertical,
  Plus,
  Sparkles,
  Ticket,
  Trash2,
  Users,
} from 'lucide-react';
import type { EventSlot } from '@/lib/api/event-content';
import { formatMoney } from '@/lib/discovery/format';
import {
  MAX_GROUP_BANDS,
  MAX_PHASES,
  bandUnitPriceMinor,
  newGroupBand,
  newPhase,
  newTier,
  type DraftGroupBand,
  type DraftPhase,
  type DraftTier,
} from '@/lib/organizer/wizard/model';
import {
  formatShortDate,
  formatTime12h,
  type ScheduleDurationType,
  type ScheduleSessionMode,
} from '@/lib/organizer/wizard/schedule';
import {
  TICKET_KINDS,
  computeBuyerAccessSummary,
  defaultBuyerInfoConfig,
  groupAttendeeCapacity,
  groupBookingCapacity,
  groupOptionAttendeeCapacity,
  groupOptionIssues,
  newGroupOption,
  scheduleDatesWithFallback,
  sessionsGroupedByDate,
  tierAttendeeCapacity,
  tierBookingCapacity,
  tierGrossPotentialMinor,
  type DraftGroupOption,
  type TicketAccessScope,
  type TicketKind,
} from '@/lib/organizer/wizard/tickets';
import {
  Badge,
  Button,
  Checkbox,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Textarea,
  useToast,
} from '@/components/ui';
import { deleteTicketType } from '@/lib/api/organizer-writes';
import { errorMessage } from '@/lib/api/errors';
import { AccordionCard } from './fields';
import { cn } from '@/lib/utils/cn';

const TICKET_KIND_ICONS: Record<TicketKind, React.ComponentType<{ className?: string }>> = {
  early_bird: Clock,
  general: Ticket,
  vip: Crown,
  group_pass: Users,
  free_entry: Gift,
  custom: Sparkles,
};

export function TicketBuilder({
  tiers,
  onChange,
  issues,
  sessions = [],
  scheduleDates = [],
  scheduleDuration,
  scheduleSessionMode,
  fallbackStartAt,
  missingError,
}: {
  tiers: DraftTier[];
  onChange: (next: DraftTier[]) => void;
  issues: Map<string, string[]>;
  sessions?: EventSlot[];
  scheduleDates?: string[];
  scheduleDuration?: ScheduleDurationType;
  scheduleSessionMode?: ScheduleSessionMode;
  fallbackStartAt?: string;
  missingError?: string;
}) {
  const [open, setOpen] = React.useState<string | null>(() => tiers[0]?.key ?? null);
  const [deleting, setDeleting] = React.useState<string | null>(null);
  const { toast } = useToast();
  const dragging = React.useRef<number | null>(null);
  const [dragOver, setDragOver] = React.useState<number | null>(null);
  const [validatedKeys, setValidatedKeys] = React.useState<Record<string, boolean>>({});
  const [initialDraft, setInitialDraft] = React.useState<DraftTier>(() => {
    const base = newTier(0);
    base.ticketKind = 'general';
    base.name = 'General Admission';
    return base;
  });

  React.useEffect(() => {
    if (tiers.length > 0 && !open) {
      // Keep an un-opened newly created tier collapsed only if user explicitly closed it
    }
  }, [tiers.length, open]);

  const patch = (key: string, changes: Partial<DraftTier>) =>
    onChange(tiers.map((tier) => (tier.key === key ? { ...tier, ...changes } : tier)));

  const move = (from: number, to: number) => {
    if (to < 0 || to >= tiers.length || from === to) return;
    const next = [...tiers];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const removeSaved = async (tier: DraftTier) => {
    if (!tier.serverId) return;
    const label = tier.name || 'this ticket';
    if (!window.confirm(`Delete “${label}”? This can’t be undone.`)) return;
    setDeleting(tier.key);
    try {
      await deleteTicketType(tier.serverId);
      onChange(tiers.filter((candidate) => candidate.key !== tier.key));
    } catch (error) {
      toast({
        variant: 'warning',
        title: 'Could not delete the ticket',
        description: errorMessage(error),
      });
    } finally {
      setDeleting(null);
    }
  };

  const add = () => {
    const tier = newTier(tiers.length);
    const firstKind = TICKET_KINDS.find((k) => k.value === tier.ticketKind);
    tier.name = firstKind?.defaultName ?? '';
    onChange([...tiers, tier]);
    setOpen(tier.key);
  };

  const duplicate = (index: number) => {
    const source = tiers[index];
    const copy: DraftTier = {
      ...source,
      key: newTier(tiers.length).key,
      serverId: undefined,
      version: undefined,
      committed: undefined,
      name: `${source.name} (copy)`.trim(),
      groupOptions: (source.groupOptions ?? []).map((opt, idx) => ({
        ...opt,
        id: newGroupOption(idx).id,
      })),
    };
    const next = [...tiers];
    next.splice(index + 1, 0, copy);
    onChange(next);
    setOpen(copy.key);
  };

  if (tiers.length === 0) {
    const localProblems = collectTierLocalProblems(
      initialDraft,
      scheduleDates,
      sessions,
      fallbackStartAt,
    );
    const showProblems = validatedKeys[initialDraft.key]
      ? localProblems
      : missingError
        ? [missingError, ...localProblems]
        : [];
    return (
      <div className="flex flex-col gap-stack" data-preview="tickets">
        <div
          data-invalid={showProblems.length > 0 ? 'true' : undefined}
          className={cn(
            'rounded-xl border bg-surface shadow-sm',
            showProblems.length > 0 ? 'border-destructive' : 'border-border',
          )}
        >
          <TicketTierConfigBody
            tier={initialDraft}
            sessions={sessions}
            scheduleDates={scheduleDates}
            scheduleDuration={scheduleDuration}
            scheduleSessionMode={scheduleSessionMode}
            fallbackStartAt={fallbackStartAt}
            problems={showProblems}
            onPatch={(changes) => {
              const promoted: DraftTier = { ...initialDraft, ...changes };
              setInitialDraft(promoted);
              onChange([promoted]);
              setOpen(promoted.key);
            }}
            onSaveConfig={() => {
              setValidatedKeys((prev) => ({ ...prev, [initialDraft.key]: true }));
              if (localProblems.length === 0) {
                onChange([initialDraft]);
                setOpen(null);
              }
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-stack" data-preview="tickets">
      <ul className="flex flex-col gap-3">
        {tiers.map((tier, index) => {
          const problems = issues.get(tier.key) ?? [];
          const expanded = open === tier.key || problems.length > 0;
          const kindMeta = TICKET_KINDS.find((k) => k.value === tier.ticketKind) ?? TICKET_KINDS[1];
          const attendeeCap = tierAttendeeCapacity(tier);
          const grossMinor = tierGrossPotentialMinor(tier);
          const localProblems = collectTierLocalProblems(
            tier,
            scheduleDates,
            sessions,
            fallbackStartAt,
          );
          const showProblems = validatedKeys[tier.key] ? localProblems : problems;

          return (
            <li
              key={tier.key}
              data-invalid={showProblems.length > 0 ? 'true' : undefined}
              draggable
              onDragStart={(event) => {
                dragging.current = index;
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragOver(index);
              }}
              onDragEnd={() => {
                dragging.current = null;
                setDragOver(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging.current !== null) move(dragging.current, index);
                dragging.current = null;
                setDragOver(null);
              }}
              className={cn(
                'rounded-xl border bg-surface shadow-sm transition-all duration-fast',
                'motion-reduce:transition-none',
                showProblems.length ? 'border-destructive' : 'border-border',
                dragOver === index && dragging.current !== index && 'ring-2 ring-primary',
                dragging.current === index && 'opacity-50',
              )}
            >
              <div className="flex flex-wrap items-center gap-1 p-stack">
                <span
                  className="cursor-grab text-foreground-subtle active:cursor-grabbing"
                  aria-hidden
                >
                  <GripVertical className="size-4" />
                </span>

                <button
                  type="button"
                  onClick={() => setOpen(expanded ? null : tier.key)}
                  aria-expanded={expanded}
                  className="flex min-h-control min-w-0 flex-1 basis-48 items-center gap-2 rounded-lg px-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-medium">
                      {tier.name || `Ticket ${index + 1}`}
                    </span>
                    <span className="block truncate text-caption tabular-nums text-muted-foreground">
                      {kindMeta.label}
                      {' · '}
                      {tier.ticketKind === 'free_entry'
                        ? '₹0 (Free)'
                        : tier.ticketKind === 'group_pass'
                          ? `${(tier.groupOptions ?? []).length} group option${(tier.groupOptions ?? []).length === 1 ? '' : 's'}`
                          : tier.price === ''
                            ? 'No price set'
                            : formatMoney(Math.round(Number(tier.price) * 100))}
                      {attendeeCap > 0 ? ` · ${attendeeCap} capacity` : ''}
                      {grossMinor > 0 ? ` · ${formatMoney(grossMinor)} potential` : ''}
                      {tier.serverId ? ' · saved' : ''}
                    </span>
                  </span>
                  <ChevronDown
                    className={cn(
                      'size-4 shrink-0 text-muted-foreground transition-transform duration-fast',
                      expanded && 'rotate-180',
                    )}
                    aria-hidden
                  />
                </button>

                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                  <IconButton
                    label={`Move ${tier.name || `ticket ${index + 1}`} up`}
                    disabled={index === 0}
                    onClick={() => move(index, index - 1)}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={`Move ${tier.name || `ticket ${index + 1}`} down`}
                    disabled={index === tiers.length - 1}
                    onClick={() => move(index, index + 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label={`Duplicate ${tier.name || `ticket ${index + 1}`}`}
                    onClick={() => duplicate(index)}
                  >
                    <Copy className="size-4" aria-hidden />
                  </IconButton>
                  <span className="mx-0.5 h-6 w-px shrink-0 bg-border" aria-hidden />
                  {!tier.serverId ? (
                    <IconButton
                      destructive
                      label={`Remove ${tier.name || `ticket ${index + 1}`}`}
                      onClick={() =>
                        onChange(tiers.filter((candidate) => candidate.key !== tier.key))
                      }
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  ) : !tier.committed ? (
                    <IconButton
                      destructive
                      disabled={deleting === tier.key}
                      label={`Delete ${tier.name || `ticket ${index + 1}`}`}
                      onClick={() => void removeSaved(tier)}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  ) : (
                    <span
                      title={`${tier.committed} sold or on hold, so this ticket can't be deleted — lower its quantity instead`}
                      className="inline-flex size-control items-center justify-center text-success-subtle-foreground"
                    >
                      <Check className="size-4" aria-hidden />
                      <span className="sr-only">Saved — {tier.committed} sold or on hold</span>
                    </span>
                  )}
                </div>
              </div>

              {expanded ? (
                <TicketTierConfigBody
                  tier={tier}
                  sessions={sessions}
                  scheduleDates={scheduleDates}
                  scheduleDuration={scheduleDuration}
                  scheduleSessionMode={scheduleSessionMode}
                  fallbackStartAt={fallbackStartAt}
                  problems={showProblems}
                  onPatch={(changes) => patch(tier.key, changes)}
                  onSaveConfig={() => {
                    setValidatedKeys((prev) => ({ ...prev, [tier.key]: true }));
                    if (localProblems.length === 0) {
                      setOpen(null);
                      toast({
                        title: 'Ticket configuration saved',
                        description: `${tier.name.trim()} is ready and queued for saving.`,
                      });
                    }
                  }}
                />
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-stack">
        <Button
          type="button"
          variant="outline"
          onClick={add}
          leftIcon={<Plus className="size-4" aria-hidden />}
        >
          Add ticket
        </Button>
      </div>
    </div>
  );
}

function TicketTierConfigBody({
  tier,
  sessions,
  scheduleDates,
  scheduleDuration,
  scheduleSessionMode,
  fallbackStartAt,
  problems,
  onPatch,
  onSaveConfig,
}: {
  tier: DraftTier;
  sessions: EventSlot[];
  scheduleDates: string[];
  scheduleDuration?: ScheduleDurationType;
  scheduleSessionMode?: ScheduleSessionMode;
  fallbackStartAt?: string;
  problems: string[];
  onPatch: (changes: Partial<DraftTier>) => void;
  onSaveConfig: () => void;
}) {
  const availableDates = React.useMemo(
    () => scheduleDatesWithFallback(scheduleDates, sessions, fallbackStartAt),
    [scheduleDates, sessions, fallbackStartAt],
  );
  const isSingleDay =
    (scheduleDuration ?? (availableDates.length <= 1 ? 'one_day' : 'several_days')) === 'one_day' &&
    availableDates.length <= 1;
  const isSingleSession =
    (scheduleSessionMode ?? (sessions.length <= 1 ? 'single' : 'multiple')) === 'single' &&
    sessions.length <= 1;
  const isSingleDaySingleSession = isSingleDay && isSingleSession;

  React.useEffect(() => {
    if (!isSingleDaySingleSession) return;
    const onlyDate = availableDates[0];
    if (!onlyDate) return;
    const currentDates = tier.selectedDates ?? [];
    if (
      tier.accessScope !== 'selected_dates' ||
      currentDates.length !== 1 ||
      currentDates[0] !== onlyDate
    ) {
      onPatch({ accessScope: 'selected_dates', selectedDates: [onlyDate] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSingleDaySingleSession, availableDates[0]]);
  const groupedSessions = React.useMemo(
    () => sessionsGroupedByDate(availableDates, sessions),
    [availableDates, sessions],
  );
  const accessSummary = React.useMemo(
    () => computeBuyerAccessSummary(tier, availableDates, sessions),
    [tier, availableDates, sessions],
  );

  const kindMeta =
    TICKET_KINDS.find((k) => k.value === (tier.ticketKind ?? 'general')) ?? TICKET_KINDS[1];
  const isGroup = tier.ticketKind === 'group_pass';
  const isFree = tier.ticketKind === 'free_entry';
  const groupOptions = tier.groupOptions ?? [];
  const selectedDates = tier.selectedDates ?? [];
  const selectedSlotIds = tier.selectedSlotIds ?? [];
  const buyerInfo = tier.buyerInfo ?? defaultBuyerInfoConfig();
  const minPerOrder = tier.minPerOrder ?? '1';
  const extendedDescription = tier.extendedDescription ?? '';
  const saleAvailability =
    tier.saleAvailability ?? (tier.saleStart || tier.saleEnd ? 'scheduled' : 'immediate');
  const accessScope = tier.accessScope ?? 'all_dates';
  const attendeeCapacity = tierAttendeeCapacity(tier);
  const bookingCapacity = tierBookingCapacity(tier);
  const grossPotentialMinor = tierGrossPotentialMinor(tier);

  const handleKindSelect = (nextKind: TicketKind) => {
    const prevDefault =
      TICKET_KINDS.find((k) => k.value === (tier.ticketKind ?? 'general'))?.defaultName ?? '';
    const nextMeta = TICKET_KINDS.find((k) => k.value === nextKind);
    const shouldSwapName = !tier.name.trim() || tier.name.trim() === prevDefault;
    const nextName =
      nextKind === 'custom'
        ? tier.name.trim() === prevDefault
          ? ''
          : tier.name
        : shouldSwapName
          ? (nextMeta?.defaultName ?? tier.name)
          : tier.name;

    const changes: Partial<DraftTier> = {
      ticketKind: nextKind,
      name: nextName,
    };

    if (nextKind === 'free_entry') {
      changes.price = '0';
    } else if (tier.ticketKind === 'free_entry' && tier.price === '0') {
      changes.price = '';
    }

    if (nextKind === 'group_pass' && groupOptions.length === 0) {
      changes.groupOptions = [newGroupOption(0)];
    }

    onPatch(changes);
  };

  const toggleDate = (dateKey: string) => {
    const exists = selectedDates.includes(dateKey);
    const next = exists
      ? selectedDates.filter((d) => d !== dateKey)
      : [...selectedDates, dateKey].sort();
    onPatch({ selectedDates: next });
  };

  const toggleSlot = (slotId: string) => {
    const exists = selectedSlotIds.includes(slotId);
    const next = exists
      ? selectedSlotIds.filter((id) => id !== slotId)
      : [...selectedSlotIds, slotId];
    onPatch({ selectedSlotIds: next });
  };

  return (
    <div className="space-y-6 border-t border-border bg-surface p-3 sm:p-card">
      {/* 1. Select ticket type */}
      <section aria-labelledby={`${tier.key}-type-heading`} className="space-y-3">
        <h3 id={`${tier.key}-type-heading`} className="text-body-sm font-semibold text-foreground">
          1. Select ticket type
        </h3>

        <div
          role="radiogroup"
          aria-label="Select ticket type"
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
        >
          {TICKET_KINDS.map((option) => {
            const Icon = TICKET_KIND_ICONS[option.value];
            const selected = tier.ticketKind === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => handleKindSelect(option.value)}
                className={cn(
                  'flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-3 text-left transition',
                  selected
                    ? 'border-success bg-success/[0.04] ring-1 ring-success'
                    : 'border-border bg-surface hover:border-border-strong',
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon
                    className={cn(
                      'size-4 shrink-0',
                      selected ? 'text-success-subtle-foreground' : 'text-muted-foreground',
                    )}
                    aria-hidden
                  />
                  <span className="truncate text-body-sm font-medium text-foreground">
                    {option.label}
                  </span>
                </span>
                {selected ? (
                  <CheckCircle2
                    className="size-4 shrink-0 text-success-subtle-foreground"
                    aria-hidden
                  />
                ) : (
                  <Circle className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Ticket configuration */}
      <section aria-labelledby={`${tier.key}-config-heading`} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3
            id={`${tier.key}-config-heading`}
            className="text-body-sm font-semibold text-foreground"
          >
            2. Ticket configuration
          </h3>
          <Badge variant="info">{kindMeta.label}</Badge>
        </div>

        <div className="space-y-3.5">
          <Field
            label="Ticket name"
            id={`${tier.key}-name`}
            value={tier.name}
            onChange={(name) => onPatch({ name })}
            placeholder={kindMeta.defaultName || 'e.g. Weekend Pass'}
            invalid={problems.some((m) => /name/i.test(m))}
          />

          <Field
            label="What's included? (optional)"
            id={`${tier.key}-description`}
            value={tier.description}
            onChange={(description) => onPatch({ description })}
            placeholder="e.g. Standing in front of the barrier"
          />

          {isGroup ? (
            <GroupPassOptionsEditor
              tierKey={tier.key}
              options={groupOptions}
              onChange={(nextGroupOptions) => {
                const nextQty = groupAttendeeCapacity(nextGroupOptions);
                const validPrices = nextGroupOptions
                  .filter((o) => o.price.trim() !== '' && Number(o.price) >= 0)
                  .map((o) => Number(o.price));
                const nextPrice =
                  validPrices.length > 0 ? String(Math.min(...validPrices)) : tier.price;
                onPatch({
                  groupOptions: nextGroupOptions,
                  ...(nextQty > 0 ? { quantity: String(nextQty) } : {}),
                  ...(validPrices.length > 0 ? { price: nextPrice } : {}),
                });
              }}
            />
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5">
                <label
                  htmlFor={`${tier.key}-price`}
                  className="text-caption font-medium text-muted-foreground"
                >
                  Ticket price (₹)
                </label>
                <Input
                  id={`${tier.key}-price`}
                  type="number"
                  min="0"
                  disabled={isFree}
                  value={isFree ? '0' : tier.price}
                  placeholder="499"
                  onChange={(e) => onPatch({ price: e.target.value })}
                  className="tabular-nums"
                />
                {isFree ? (
                  <p className="text-caption text-muted-foreground">
                    Free Entry tickets are always priced at ₹0.
                  </p>
                ) : null}
              </div>

              <Field
                label="Tickets available"
                id={`${tier.key}-qty`}
                value={tier.quantity}
                onChange={(quantity) => onPatch({ quantity })}
                type="number"
                min="1"
                placeholder="100"
              />
            </div>
          )}
        </div>
      </section>

      {/* 3. Ticket access */}
      <section aria-labelledby={`${tier.key}-access-heading`} className="space-y-3.5">
        <div>
          <h3
            id={`${tier.key}-access-heading`}
            className="text-body-sm font-semibold text-foreground"
          >
            3. Ticket access
          </h3>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {isSingleDaySingleSession
              ? 'This ticket is automatically associated with your selected event date.'
              : 'The Schedule step provides available dates and sessions. Decide what this ticket allows buyers to attend.'}
          </p>
        </div>

        {isSingleDaySingleSession ? (
          <div className="space-y-2.5 rounded-xl border border-success bg-success/[0.04] p-3.5 ring-1 ring-success">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="block text-body-sm font-semibold text-foreground">
                  Select date
                </span>
                <span className="block text-caption text-muted-foreground">
                  {availableDates[0]
                    ? `Included event date: ${formatShortDate(availableDates[0])}`
                    : 'Choose an event date on the Schedule step.'}
                </span>
              </div>
              <CheckCircle2
                className="size-4 shrink-0 text-success-subtle-foreground"
                aria-hidden
              />
            </div>
          </div>
        ) : (
          <>
            <RadioGroup
              value={accessScope}
              onValueChange={(value) => onPatch({ accessScope: value as TicketAccessScope })}
              className="space-y-2.5"
            >
              {(
                [
                  {
                    value: 'all_dates' as const,
                    title: 'All event dates',
                    desc: 'Access to all dates and sessions.',
                  },
                  ...(!isSingleDay
                    ? [
                        {
                          value: 'selected_dates' as const,
                          title: 'Selected dates',
                          desc: 'Choose any combination of event dates.',
                        },
                      ]
                    : []),
                  ...(!isSingleSession
                    ? [
                        {
                          value: 'selected_sessions' as const,
                          title: 'Selected sessions',
                          desc: 'Choose individual sessions across event dates.',
                        },
                      ]
                    : []),
                ] as const
              ).map((opt) => {
                const active = accessScope === opt.value;
                return (
                  <label
                    key={opt.value}
                    htmlFor={`${tier.key}-scope-${opt.value}`}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3.5 transition',
                      active
                        ? 'border-success bg-success/[0.04] ring-1 ring-success'
                        : 'border-border bg-surface hover:border-border-strong',
                    )}
                  >
                    <div className="min-w-0">
                      <span className="block text-body-sm font-semibold text-foreground">
                        {opt.title}
                      </span>
                      <span className="block text-caption text-muted-foreground">{opt.desc}</span>
                    </div>
                    <RadioGroupItem id={`${tier.key}-scope-${opt.value}`} value={opt.value} />
                  </label>
                );
              })}
            </RadioGroup>

            {/* Sub-picker for Selected dates */}
            {!isSingleDay && tier.accessScope === 'selected_dates' ? (
              <div className="space-y-2.5 rounded-xl border border-border bg-sunken/50 p-3.5">
                <p className="text-caption font-semibold text-foreground">
                  Choose applicable dates
                </p>
                {availableDates.length === 0 ? (
                  <p className="text-caption text-muted-foreground">
                    No dates configured in Schedule yet. Add dates in Schedule &amp; Venue first.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {availableDates.map((dateKey) => {
                      const checked = selectedDates.includes(dateKey);
                      const countOnDay = sessions.filter(
                        (s) =>
                          s.is_active &&
                          (s.event_date === dateKey || s.starts_at.slice(0, 10) === dateKey),
                      ).length;
                      return (
                        <label
                          key={dateKey}
                          className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-surface px-3 py-2 text-body-sm"
                        >
                          <Checkbox checked={checked} onCheckedChange={() => toggleDate(dateKey)} />
                          <span className="min-w-0 flex-1 truncate font-medium">
                            {formatShortDate(dateKey)}
                          </span>
                          {countOnDay > 0 ? (
                            <span className="text-caption text-muted-foreground">
                              {countOnDay} {countOnDay === 1 ? 'session' : 'sessions'}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}

            {/* Sub-picker for Selected sessions */}
            {!isSingleSession && tier.accessScope === 'selected_sessions' ? (
              <div className="space-y-3 rounded-xl border border-border bg-sunken/50 p-3.5">
                <p className="text-caption font-semibold text-foreground">
                  Choose applicable sessions
                </p>
                {groupedSessions.length === 0 ||
                groupedSessions.every((g) => g.sessions.length === 0) ? (
                  <p className="text-caption text-muted-foreground">
                    No individual sessions configured yet. Add sessions on the Schedule step first.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {groupedSessions.map((group) => {
                      if (group.sessions.length === 0) return null;
                      return (
                        <div
                          key={group.date}
                          className="space-y-1.5 border-b border-border/60 pb-2.5 last:border-b-0 last:pb-0"
                        >
                          <p className="text-caption font-semibold text-foreground">
                            {formatShortDate(group.date)}
                          </p>
                          <div className="space-y-1.5">
                            {group.sessions.map((session) => {
                              const checked = selectedSlotIds.includes(session.id);
                              const startClock = toLocalTimeLabel(session.starts_at);
                              const endClock = session.ends_at
                                ? toLocalTimeLabel(session.ends_at)
                                : '';
                              return (
                                <label
                                  key={session.id}
                                  className="flex cursor-pointer items-start gap-2.5 rounded-lg px-1 py-1 text-body-sm"
                                >
                                  <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => toggleSlot(session.id)}
                                    className="mt-0.5"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block font-medium text-foreground">
                                      {session.label || 'Untitled session'}
                                    </span>
                                    <span className="block text-caption tabular-nums text-muted-foreground">
                                      {startClock}
                                      {endClock ? ` – ${endClock}` : ''}
                                    </span>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </>
        )}

        {/* Buyer access summary */}
        <div className="space-y-1.5 rounded-xl border border-border bg-sunken/40 p-3.5">
          <p className="text-body-sm font-semibold text-foreground">Buyer access summary</p>
          <div className="flex items-center justify-between text-caption">
            <span className="text-muted-foreground">Valid dates</span>
            <span className="font-semibold tabular-nums text-foreground">
              {accessSummary.validDates}
            </span>
          </div>
          <div className="flex items-center justify-between text-caption">
            <span className="text-muted-foreground">Included sessions</span>
            <span className="font-semibold tabular-nums text-foreground">
              {accessSummary.includedSessions}
            </span>
          </div>
          <p className="pt-1 text-caption text-muted-foreground">{accessSummary.entitlementText}</p>
        </div>
      </section>

      {/* 4. Pricing and sales */}
      <section aria-labelledby={`${tier.key}-sales-heading`} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3
            id={`${tier.key}-sales-heading`}
            className="text-body-sm font-semibold text-foreground"
          >
            4. Pricing and sales
          </h3>
          <Badge variant="outline">Optional settings</Badge>
        </div>

        <div className="space-y-3">
          <p className="text-caption font-medium text-foreground">Sale availability</p>
          <RadioGroup
            value={saleAvailability}
            onValueChange={(value) => {
              const mode = value as 'immediate' | 'scheduled';
              onPatch(
                mode === 'immediate'
                  ? { saleAvailability: 'immediate', saleStart: '', saleEnd: '' }
                  : { saleAvailability: 'scheduled' },
              );
            }}
            className="space-y-2"
          >
            <label
              htmlFor={`${tier.key}-sale-immediate`}
              className="flex cursor-pointer items-center gap-2.5 text-body-sm"
            >
              <RadioGroupItem id={`${tier.key}-sale-immediate`} value="immediate" />
              <span>Start selling immediately</span>
            </label>
            <label
              htmlFor={`${tier.key}-sale-scheduled`}
              className="flex cursor-pointer items-center gap-2.5 text-body-sm"
            >
              <RadioGroupItem id={`${tier.key}-sale-scheduled`} value="scheduled" />
              <span>Set sale start and end dates</span>
            </label>
          </RadioGroup>

          {saleAvailability === 'scheduled' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Sale starts"
                id={`${tier.key}-sale-start`}
                type="datetime-local"
                value={tier.saleStart}
                onChange={(saleStart) => onPatch({ saleStart })}
              />
              <Field
                label="Sale ends"
                id={`${tier.key}-sale-end`}
                type="datetime-local"
                value={tier.saleEnd}
                onChange={(saleEnd) => onPatch({ saleEnd })}
              />
            </div>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Minimum per order"
              id={`${tier.key}-min-order`}
              type="number"
              min="1"
              value={minPerOrder}
              onChange={(val) => onPatch({ minPerOrder: val })}
            />
            <Field
              label="Maximum per order"
              id={`${tier.key}-max-order`}
              type="number"
              min="1"
              value={tier.maxPerOrder}
              onChange={(maxPerOrder) => onPatch({ maxPerOrder })}
            />
          </div>
          {isGroup ? (
            <p className="text-caption text-muted-foreground">
              Limits apply to the number of group bookings per order (available: {bookingCapacity}).
            </p>
          ) : null}
        </div>

        {/* Additional ticket settings */}
        <AccordionCard
          toggle
          title="Additional ticket settings"
          count={
            extendedDescription.trim() ||
            buyerInfo.per_person ||
            buyerInfo.require_name ||
            buyerInfo.require_phone
              ? 'Configured'
              : undefined
          }
        >
          <p className="text-caption text-muted-foreground">Optional advanced configurations</p>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={`${tier.key}-ext-desc`}>Ticket description</Label>
              <Textarea
                id={`${tier.key}-ext-desc`}
                rows={3}
                value={extendedDescription}
                onChange={(e) => onPatch({ extendedDescription: e.target.value })}
                placeholder="Share important details about this ticket..."
              />
            </div>

            <div className="space-y-2.5">
              <p className="text-caption font-semibold text-foreground">Buyer information</p>
              <label className="flex cursor-pointer items-center gap-2.5 text-body-sm">
                <Checkbox
                  checked={buyerInfo.per_person}
                  onCheckedChange={(checked) =>
                    onPatch({
                      buyerInfo: { ...buyerInfo, per_person: Boolean(checked) },
                    })
                  }
                />
                <span>Ask for attendee details for every person</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 text-body-sm">
                <Checkbox
                  checked={buyerInfo.require_name}
                  onCheckedChange={(checked) =>
                    onPatch({
                      buyerInfo: { ...buyerInfo, require_name: Boolean(checked) },
                    })
                  }
                />
                <span>Require attendee name</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 text-body-sm">
                <Checkbox
                  checked={buyerInfo.require_phone}
                  onCheckedChange={(checked) =>
                    onPatch({
                      buyerInfo: { ...buyerInfo, require_phone: Boolean(checked) },
                    })
                  }
                />
                <span>Require phone number</span>
              </label>
            </div>

            {!isGroup && !isFree ? (
              <div className="space-y-3 border-t border-border/60 pt-3">
                <PhaseEditor tier={tier} onChange={(phases) => onPatch({ phases })} />
                <GroupBandEditor tier={tier} onChange={(groupBands) => onPatch({ groupBands })} />
              </div>
            ) : null}
          </div>
        </AccordionCard>
      </section>

      {/* Configuration summary */}
      <section className="space-y-2 rounded-xl border border-border bg-sunken/40 p-4">
        <h4 className="text-body-sm font-semibold text-foreground">Configuration summary</h4>
        <div className="space-y-1 text-caption">
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Ticket name</span>
            <span className="font-medium text-foreground">{tier.name.trim() || '—'}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Ticket type</span>
            <span className="font-medium text-foreground">{kindMeta.label}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-muted-foreground">Attendee capacity</span>
            <span className="font-semibold tabular-nums text-foreground">{attendeeCapacity}</span>
          </div>
          <div className="flex justify-between gap-2 pt-1">
            <span className="text-muted-foreground">Gross potential</span>
            <span className="font-semibold tabular-nums text-success-subtle-foreground">
              {formatMoney(grossPotentialMinor)}
            </span>
          </div>
        </div>
      </section>

      {problems.length > 0 ? (
        <ul
          role="alert"
          className="flex flex-col gap-1 rounded-xl border border-border bg-muted p-3 text-caption font-medium text-foreground"
        >
          {problems.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}

      <Button type="button" onClick={onSaveConfig} className="w-full">
        Save ticket configuration
      </Button>
    </div>
  );
}

function GroupPassOptionsEditor({
  tierKey,
  options,
  onChange,
}: {
  tierKey: string;
  options: DraftGroupOption[];
  onChange: (next: DraftGroupOption[]) => void;
}) {
  const totalBookings = groupBookingCapacity(options);
  const totalAttendees = groupAttendeeCapacity(options);

  const updateOpt = (id: string, changes: Partial<DraftGroupOption>) =>
    onChange(options.map((opt) => (opt.id === id ? { ...opt, ...changes } : opt)));

  return (
    <div className="space-y-3">
      <div>
        <h4 className="text-body-sm font-semibold text-foreground">Group ticket options</h4>
        <p className="mt-0.5 text-caption text-muted-foreground">
          Create any number of group options. Each option has its own price and quantity.
        </p>
      </div>

      <div className="space-y-3">
        {options.map((opt, idx) => {
          const cap = groupOptionAttendeeCapacity(opt);
          return (
            <div
              key={opt.id}
              className="space-y-3 rounded-xl border border-border bg-sunken/30 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-sm font-semibold text-foreground">
                  Group option {idx + 1}
                </span>
                <IconButton
                  destructive
                  label={`Delete Group option ${idx + 1}`}
                  onClick={() => onChange(options.filter((o) => o.id !== opt.id))}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="People"
                  id={`${tierKey}-${opt.id}-people`}
                  type="number"
                  min="1"
                  value={opt.people}
                  placeholder="2"
                  onChange={(people) => updateOpt(opt.id, { people })}
                />
                <Field
                  label="Ticket price (₹)"
                  id={`${tierKey}-${opt.id}-price`}
                  type="number"
                  min="0"
                  value={opt.price}
                  placeholder="199"
                  onChange={(price) => updateOpt(opt.id, { price })}
                />
              </div>

              <Field
                label="Group tickets available"
                id={`${tierKey}-${opt.id}-qty`}
                type="number"
                min="1"
                value={opt.quantity}
                placeholder="50"
                onChange={(quantity) => updateOpt(opt.id, { quantity })}
              />

              <div className="flex items-center justify-between border-t border-border/60 pt-2 text-caption">
                <span className="text-muted-foreground">Attendee capacity</span>
                <span className="font-semibold tabular-nums text-foreground">
                  {cap} {cap === 1 ? 'person' : 'people'}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <Button
        type="button"
        variant="outline"
        onClick={() => onChange([...options, newGroupOption(options.length)])}
        leftIcon={<Plus className="size-4" aria-hidden />}
        className="w-full"
      >
        Add more group option
      </Button>

      <div className="space-y-1 border-t border-border/60 pt-2 text-caption">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Total group ticket capacity</span>
          <span className="font-semibold tabular-nums text-foreground">{totalBookings}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Total attendee capacity</span>
          <span className="font-semibold tabular-nums text-foreground">{totalAttendees}</span>
        </div>
      </div>
    </div>
  );
}

function collectTierLocalProblems(
  tier: DraftTier,
  scheduleDates: readonly string[],
  sessions: readonly EventSlot[],
  fallbackStartAt?: string,
): string[] {
  const problems: string[] = [];
  if (!tier.name.trim()) problems.push('Ticket name is required.');
  if (tier.ticketKind === 'group_pass') {
    problems.push(...groupOptionIssues(tier.name, tier.groupOptions ?? []));
  } else {
    const price = Number(tier.price);
    if (tier.price.trim() === '' || Number.isNaN(price) || price < 0) {
      problems.push('Ticket price cannot be negative or blank.');
    }
    if (tier.ticketKind === 'free_entry' && price !== 0) {
      problems.push('Free Entry tickets must have a price of ₹0.');
    }
    const qty = Number(tier.quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      problems.push('Tickets available must be a whole number of at least 1.');
    }
  }
  const availableDates = scheduleDatesWithFallback(scheduleDates, sessions, fallbackStartAt);
  const selDates = tier.selectedDates ?? [];
  const selSlots = tier.selectedSlotIds ?? [];
  if (tier.accessScope === 'selected_dates') {
    if (selDates.length === 0) {
      problems.push('Select at least one event date.');
    } else if (availableDates.length > 0 && selDates.some((d) => !availableDates.includes(d))) {
      problems.push('Selected dates must exist in the saved Schedule.');
    }
  } else if (tier.accessScope === 'selected_sessions') {
    if (selSlots.length === 0) {
      problems.push('Select at least one session.');
    } else if (sessions.length > 0) {
      const validIds = new Set(sessions.map((s) => s.id));
      if (selSlots.some((id) => !validIds.has(id))) {
        problems.push('Selected sessions must exist in the saved Schedule.');
      }
    }
  }
  if (tier.saleAvailability === 'scheduled') {
    if (tier.saleStart && tier.saleEnd && new Date(tier.saleEnd) <= new Date(tier.saleStart)) {
      problems.push('Sale end date must be after sale start date.');
    }
  }
  const minOrd = Number(tier.minPerOrder || '1');
  const maxOrd = Number(tier.maxPerOrder || '10');
  const bookingCap = tierBookingCapacity(tier);
  if (!Number.isInteger(minOrd) || minOrd < 1) {
    problems.push('Minimum per order must be at least 1.');
  } else if (!Number.isInteger(maxOrd) || maxOrd < minOrd) {
    problems.push('Minimum per order cannot exceed maximum per order.');
  } else if (bookingCap >= 1 && maxOrd > bookingCap) {
    problems.push(
      `Maximum per order (${maxOrd}) cannot exceed available booking quantity (${bookingCap}).`,
    );
  }
  return problems;
}

function toLocalTimeLabel(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.valueOf())) return iso;
  const pad = (v: number) => String(v).padStart(2, '0');
  return formatTime12h(`${pad(dt.getHours())}:${pad(dt.getMinutes())}`);
}

function GroupBandEditor({
  tier,
  onChange,
}: {
  tier: DraftTier;
  onChange: (bands: DraftGroupBand[]) => void;
}) {
  const bands = tier.groupBands;
  const atLimit = bands.length >= MAX_GROUP_BANDS;

  const update = (key: string, changes: Partial<DraftGroupBand>) =>
    onChange(bands.map((band) => (band.key === key ? { ...band, ...changes } : band)));

  return (
    <AccordionCard toggle title="Group prices" count={bands.length ? `${bands.length}` : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-stack">
        <div className="flex min-w-0 flex-col gap-1" />
        <Button
          variant="outline"
          size="sm"
          disabled={atLimit}
          onClick={() => onChange([...bands, newGroupBand(bands.length)])}
          leftIcon={<Plus className="size-4" aria-hidden />}
        >
          Add group price
        </Button>
      </div>

      {bands.length ? (
        <ul className="flex flex-col gap-stack">
          {bands.map((band, index) => {
            const people = Number(band.minQuantity) || 0;
            const perTicket =
              people >= 2 && band.totalPrice !== '' ? bandUnitPriceMinor(band) : null;
            return (
              <li
                key={band.key}
                className="flex flex-col gap-stack rounded-lg border border-border bg-surface p-stack"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-caption font-medium text-muted-foreground">
                    {(band.description ?? '').trim() ||
                      (band.minQuantity
                        ? `${band.minQuantity} people`
                        : `Group price ${index + 1}`)}
                  </span>
                  <IconButton
                    label="Remove this group price"
                    onClick={() => onChange(bands.filter((row) => row.key !== band.key))}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>

                <div className="grid gap-stack sm:grid-cols-3">
                  <Field
                    label="People"
                    id={`${band.key}-min`}
                    value={band.minQuantity ?? ''}
                    onChange={(value) => update(band.key, { minQuantity: value })}
                    type="number"
                    min="2"
                  />
                  <Field
                    label="Total price (₹)"
                    id={`${band.key}-price`}
                    value={band.totalPrice ?? ''}
                    onChange={(value) => update(band.key, { totalPrice: value })}
                    type="number"
                    min="1"
                  />
                  <Field
                    label="Description"
                    id={`${band.key}-description`}
                    value={band.description ?? ''}
                    onChange={(value) => update(band.key, { description: value })}
                    placeholder="e.g., Couples, Single, Family"
                  />
                </div>

                {perTicket !== null ? (
                  <p className="text-caption text-muted-foreground">
                    {formatMoney(perTicket)} per ticket
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}

      {atLimit ? (
        <p className="text-caption text-muted-foreground">
          That is the maximum ({MAX_GROUP_BANDS}).
        </p>
      ) : null}
    </AccordionCard>
  );
}

function PhaseEditor({
  tier,
  onChange,
}: {
  tier: DraftTier;
  onChange: (phases: DraftPhase[]) => void;
}) {
  const phases = tier.phases;
  const atLimit = phases.length >= MAX_PHASES;

  const update = (key: string, changes: Partial<DraftPhase>) =>
    onChange(phases.map((phase) => (phase.key === key ? { ...phase, ...changes } : phase)));

  return (
    <AccordionCard
      toggle
      title="Pricing phases"
      count={phases.length ? `${phases.length}` : undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-stack">
        <div className="flex min-w-0 flex-col gap-1" />
        <Button
          variant="outline"
          size="sm"
          disabled={atLimit}
          onClick={() => onChange([...phases, newPhase(phases.length)])}
          leftIcon={<Plus className="size-4" aria-hidden />}
        >
          Add pricing phase
        </Button>
      </div>

      {phases.length ? (
        <ul className="flex flex-col gap-stack">
          {phases.map((phase, index) => (
            <li
              key={phase.key}
              className="flex flex-col gap-stack rounded-lg border border-border bg-surface p-stack"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption font-medium text-muted-foreground">
                  Phase {index + 1} of {phases.length}
                </span>
                <IconButton
                  destructive
                  label={`Remove phase ${index + 1} from ${tier.name || 'this ticket'}`}
                  onClick={() =>
                    onChange(phases.filter((candidate) => candidate.key !== phase.key))
                  }
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </div>
              <div className="grid gap-stack-lg sm:grid-cols-2">
                <Field
                  label="Name"
                  id={`${phase.key}-name`}
                  value={phase.name}
                  onChange={(value) => update(phase.key, { name: value })}
                  placeholder={index === 0 ? 'Early bird' : `Phase ${index + 1}`}
                />
                <Field
                  label="Price (₹)"
                  id={`${phase.key}-price`}
                  value={phase.price}
                  onChange={(value) => update(phase.key, { price: value })}
                  type="number"
                  min="1"
                  placeholder="399"
                />
                <Field
                  label="Ends at"
                  id={`${phase.key}-ends`}
                  value={phase.endsAt}
                  onChange={(value) => update(phase.key, { endsAt: value })}
                  type="datetime-local"
                />
                <Field
                  label="Seat cap"
                  id={`${phase.key}-qty`}
                  value={phase.quantity}
                  onChange={(value) => update(phase.key, { quantity: value })}
                  type="number"
                  min="1"
                  placeholder="100"
                />
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {atLimit ? (
        <p className="text-caption text-muted-foreground">
          That is the limit of {MAX_PHASES} phases.
        </p>
      ) : null}
    </AccordionCard>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  destructive,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-control items-center justify-center rounded-full transition-colors duration-fast',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        'disabled:opacity-40 disabled:hover:bg-transparent',
        destructive
          ? 'text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-subtle-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function Field({
  label,
  id,
  value,
  onChange,
  type = 'text',
  placeholder,
  hint,
  min,
  invalid,
}: {
  label: string;
  id: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  hint?: string;
  min?: string;
  invalid?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-caption font-medium text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        type={type}
        min={min}
        value={value}
        invalid={invalid}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={cn(type === 'number' && 'tabular-nums')}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-caption text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
