'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CopyPlus, Eye, Redo2, RefreshCw, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui';
import { fetchOwnerSlots } from '@/lib/api/event-content';
import { useAuth } from '@/lib/auth/auth-provider';
import { useOrganizations } from '@/lib/identity/scope';
import { useToast } from '@/components/ui/toast';
import { useInvalidateOrganizer } from '@/lib/organizer/queries';
import { describePublishFailure } from '@/lib/organizer/publish-error';
import { FlatFormContext } from './fields';
import {
  POSTER_BLOCKER,
  completion,
  createGaps,
  draftStorageKey,
  priceSummary,
  stepStatus,
  validate,
  type Draft,
  type StepId,
} from '@/lib/organizer/wizard/model';
import { formatMoney } from '@/lib/discovery/format';
import { checklistItems } from '@/lib/organizer/wizard/checklist';
import {
  PHASES,
  memberAnchor,
  phaseAt,
  phaseIndex,
  phaseOf,
  type PhaseId,
  type PhaseMember,
} from '@/lib/organizer/wizard/phases';
import { CouponsStep, usePendingCouponFlush } from './coupons-step';
import { StepTracker } from './step-tracker';

/**
 * The step a phase OPENS on.
 *
 * `step` stays a `StepId` because everything downstream is keyed by one, so
 * moving to a phase means moving to its first validating member. `coupons` is
 * skipped: it is not a `StepId`, and a phase that began there would put the
 * optional thing at the top of a form whose required fields are below it.
 */
function firstMemberStep(phase: { members: readonly PhaseMember[] }): StepId {
  const first = phase.members.find((member): member is StepId => member !== 'coupons');
  return first ?? 'basics';
}
import { useActiveOrganization } from '@/lib/organizer/active-organization';
import { useWizard, type SaveState } from '@/lib/organizer/wizard/use-wizard';
import { cn } from '@/lib/utils/cn';
import { Skeleton } from '../primitives';
import { BasicsStep, ScheduleStep, VenueStep } from './steps';
import { DetailsStep, missingForSave } from './details-step';
import { PublishChecklist } from './publish-checklist';
import { SeatedGenderPrices } from './seated-gender-prices';
import { MediaStep } from './media-step';
import { SeoStep } from './seo-step';
import { TicketBuilder } from './ticket-builder';
import { SeatingPanel } from './seating-panel';
import { AccessPanel } from './access-panel';
import { CoHostPanel } from './cohost-panel';
import { LivePreview } from './preview';
import { ReviewStep } from './review';

import { fetchEventContent } from '@/lib/api/event-content';
import { fetchEventCrew } from '@/lib/api/crew';
import { fetchOwnerEventDetail, fetchOwnerEventTiers } from '@/lib/api/organizer';
import { WizardActionBar, saveSummary } from './action-bar';

/**
 * The event creation wizard.
 *
 * THREE COLUMNS: a step rail that is always reachable, one editing surface at
 * a time capped at 900px, and a sticky live preview. Below `xl` the preview
 * moves behind a toggle; below `lg` the rail becomes a horizontal stepper.
 *
 * EVERY STEP IS CLICKABLE FROM THE START, not just completed ones. The brief
 * asked for "clickable after completion", and that is the one instruction here
 * worth pushing back on: an organizer who knows their ticket tiers but not yet
 * their venue should be able to enter them. Nothing is lost — the draft is
 * local until it is valid, the Review step lists what is missing, and the
 * publish button stays disabled until the server would accept it. Gating
 * navigation would only make the form feel like the government form the brief
 * asked me to avoid.
 *
 * ── ONE FILLED ACTION PER STEP, AND IT IS ALWAYS IN THE SAME PLACE ─────────
 *
 * The near-black `<Button>` pill is spent on the step footer's forward action
 * and nowhere else — on Review, where there is no next step, it is spent on
 * Submit instead. Everything a step offers on the way (add a ticket, upload
 * images, add an FAQ) is an `outline` or `ghost` control, because a screen with
 * four filled buttons has no primary action, only four claims to be one. An
 * organizer building an event learns one target and stops hunting for it.
 *
 * The step rail wears the warm `--nav-active` pill for "you are here" rather
 * than a brand fill, which is the same distinction the account and site shells
 * draw: cream means where you are, near-black means press me. The violet that
 * survives in this file is wayfinding only — the completion bar and a timeline
 * marker.
 *
 * ── THE ORGANISATION IS RESOLVED, NEVER GUESSED ───────────────────────────
 *
 * This used to be `useWizard(orgs[0]?.id ?? '')`, and both halves of that were
 * wrong. `orgs[0]` is a guess whenever an account owns more than one company,
 * and the `?? ''` was what a `useState` initialiser captured on the very first
 * render — before `GET /organizations/` had answered — so a fresh draft could
 * keep an empty id forever and silently never create the event.
 *
 * Now the hook is handed the account and the FULL list of ids that account
 * owns, and does its own resolution once both are known: one owned
 * organisation is adopted, several means the organizer picks (the field below
 * appears only then), and an id that is not in the list is never sent. That
 * list is the same server truth `EventService.create_event` checks against, so
 * "Only the owning organization can manage this event." is not reachable from
 * here any more.
 */
/** The members of the single-page form, in the order the form reads top to bottom. */
const SINGLE_PAGE_ORDER: readonly PhaseMember[] = [
  'basics',
  'details',
  'schedule',
  'venue',
  'tickets',
  'coupons',
  'media',
];

export function EventWizard({
  eventId,
  cloneFrom,
  layout = 'steps',
}: { eventId?: string; cloneFrom?: string; layout?: 'steps' | 'single' } = {}) {
  const router = useRouter();
  const invalidate = useInvalidateOrganizer();
  // Aliased: `status` below is the per-step rail state, which is a different
  // question entirely.
  const { user, status: authStatus } = useAuth();

  // The SAME query the shell and the scope switcher already ran, so this costs
  // no extra request — and, more to the point, it cannot disagree with them
  // about which organisations exist.
  const organizationsQuery = useOrganizations();
  const { toast } = useToast();
  // A pressed "Save draft" gets an acknowledgement; autosave stays silent.
  const manualSaveRef = React.useRef(false);
  const orgs = React.useMemo(() => organizationsQuery.data?.data ?? [], [organizationsQuery.data]);
  const organizationIds = React.useMemo(() => orgs.map((org) => org.id), [orgs]);

  /**
   * EDIT MODE: the event as the server has it, plus its tiers.
   *
   * The tiers come from the ORGANIZER endpoint, not the public
   * `GET /events/{id}/ticket-types`. The public one is `public` with an
   * `s-maxage`, which is right for the ticket panel and wrong here: every row
   * carries the `version` this editor's conditional updates depend on, and a
   * version out of a shared cache is one that may already be behind. The
   * failure is not a stale number — it is a 409 the save engine answers by
   * RELOADING rather than retrying, so edits are silently undone in a loop.
   *
   * Both are `staleTime: Infinity` for this mount. Refetching under an open
   * editor would hand hydration a different event mid-session; the save engine
   * already handles a genuine 409 by reloading, which is the moment to pick up
   * somebody else's change.
   */
  const editing = Boolean(eventId);
  // CLONE MODE: fill a new draft from an event that already exists. Ignored
  // when editing — one screen cannot both be a new event and an existing one,
  // and `existing` winning is the safer of the two ways to resolve it.
  const cloning = Boolean(cloneFrom) && !editing;
  const sourceId = eventId ?? cloneFrom ?? null;
  const needsSource = editing || cloning;

  // ── THE OWNER ENDPOINT, NOT THE PUBLIC ONE ─────────────────────────────
  //
  // This read `fetchEventDetail` — the PUBLIC detail, which resolves only
  // live and cancelled events. So every draft answered 404 and this component
  // rendered "That event is not available" about an event the organizer owns
  // and had just clicked in their own list. A finished event could not be
  // cloned for the same reason, which is the one somebody most wants to run
  // again.
  //
  // `GET /organizer/events/{id}` is owner-scoped and status-blind. A miss is
  // still a 404 for both "not yours" and "does not exist", so the branch
  // below stays correct.
  const eventQuery = useQuery({
    queryKey: ['organizer', 'source-event', sourceId],
    queryFn: () => fetchOwnerEventDetail(sourceId as string),
    enabled: needsSource,
    staleTime: Infinity,
    retry: 1,
  });
  const editTiersQuery = useQuery({
    queryKey: ['organizer', 'source-tiers', sourceId],
    queryFn: () => fetchOwnerEventTiers(sourceId as string),
    enabled: needsSource,
    staleTime: Infinity,
    retry: 1,
  });
  // The collections a clone has to carry. Only fetched when cloning: the edit
  // path reads them through its own server-backed sub-editors, which own
  // their invalidation.
  const cloneContentQuery = useQuery({
    queryKey: ['organizer', 'source-content', sourceId],
    queryFn: () => fetchEventContent(sourceId as string),
    enabled: cloning,
    staleTime: Infinity,
    retry: 1,
  });
  const cloneCrewQuery = useQuery({
    queryKey: ['organizer', 'source-crew', sourceId],
    queryFn: () => fetchEventCrew(sourceId as string),
    enabled: cloning,
    staleTime: Infinity,
    retry: 1,
  });
  // The organizer's own slot list, which unlike the public content payload
  // includes sessions that are switched OFF. A clone should carry a paused
  // session too — the copy is a fresh event where nothing is paused yet.
  const cloneSlotsQuery = useQuery({
    queryKey: ['organizer', 'source-slots', sourceId],
    queryFn: () => fetchOwnerSlots(sourceId as string),
    enabled: cloning,
    staleTime: Infinity,
    retry: 1,
  });

  const existing = React.useMemo(
    () =>
      editing && eventQuery.data && editTiersQuery.data
        ? { event: eventQuery.data, tiers: editTiersQuery.data }
        : null,
    [editing, eventQuery.data, editTiersQuery.data],
  );

  const cloneSource = React.useMemo(() => {
    if (
      !cloning ||
      !eventQuery.data ||
      !editTiersQuery.data ||
      !cloneContentQuery.data ||
      !cloneCrewQuery.data ||
      !cloneSlotsQuery.data
    ) {
      return null;
    }
    return {
      event: eventQuery.data,
      tiers: editTiersQuery.data,
      content: {
        faqs: cloneContentQuery.data.faqs,
        timeline: cloneContentQuery.data.timeline,
        slots: cloneSlotsQuery.data,
        crewIds: cloneCrewQuery.data.map((row) => row.id),
      },
    };
  }, [
    cloning,
    eventQuery.data,
    editTiersQuery.data,
    cloneContentQuery.data,
    cloneCrewQuery.data,
    cloneSlotsQuery.data,
  ]);

  // A new event is created under the organisation the dashboard is scoped to,
  // so the form never asks which one. Editing keeps the full list: the event
  // already belongs to somebody, and a co-host's event is not in this scope.
  const { organization: activeOrganization } = useActiveOrganization();
  const wizardOrganizationIds = React.useMemo(
    () => (!editing && activeOrganization ? [activeOrganization.id] : organizationIds),
    [editing, activeOrganization, organizationIds],
  );

  const wizard = useWizard({
    userId: user?.id ?? null,
    organizationIds: wizardOrganizationIds,
    // In edit mode the event has to be IN HAND before hydration runs — the
    // effect is synchronous and commits once. Gating here rather than letting
    // it hydrate an empty draft first is what stops the editor flashing a
    // blank form over a real event and, worse, autosaving it.
    ready:
      authStatus === 'authenticated' &&
      organizationsQuery.isSuccess &&
      (!editing || Boolean(existing)) &&
      // A clone gates the same way and for the same reason: hydration commits
      // once, so letting it run before the source has landed would seed an
      // EMPTY draft and then never fill it — a Clone press that opens a blank
      // form, which is indistinguishable from the feature not working.
      (!cloning || Boolean(cloneSource)),
    existing,
    cloneSource,
  });

  React.useEffect(() => {
    if (!manualSaveRef.current || wizard.savedAt == null) return;
    manualSaveRef.current = false;
    toast({ title: 'Draft saved', description: 'Everything so far is stored.' });
  }, [wizard.savedAt, toast]);
  const { draft, update, setTiers } = wizard;
  // Creates promo codes typed before the event existed, once it has an id.
  usePendingCouponFlush(draft, update);
  // A co-host with the `edit` right opens the SAME editor on somebody else's
  // event. They change the page, never the sale: tickets, coupons, access and
  // publishing stay with the host (the API refuses them anyway — hiding them is
  // so the editor does not offer controls whose every press would fail).
  const coHostEditing =
    editing &&
    Boolean(existing) &&
    !organizationIds.includes(existing?.event.organization_id ?? '');
  const [seatedTiers, setSeatedTiers] = React.useState(false);
  // The save engine's health, handed to the steps that render a
  // NeedsSavedDraft panel and to Review — one object, so the badge, the
  // panels and the blocker card all repeat the SAME truth.
  const save = React.useMemo(
    () => ({ state: wizard.state, error: wizard.error }),
    [wizard.state, wizard.error],
  );

  /**
   * The event's sessions, so the tickets step can ask which showtime a tier
   * sells. Only queried once the draft exists on the server — slots are stored
   * against the event, so before that there is nothing to ask for and no
   * question to put to the organiser.
   *
   * The SAME query key the sessions editor writes through, so adding a session
   * on the Schedule step is visible in the tier form without a reload.
   */
  const queryClient = useQueryClient();
  const slotsQuery = useQuery({
    queryKey: ['event-slots', draft.eventId],
    queryFn: () => fetchOwnerSlots(draft.eventId as string),
    enabled: Boolean(draft.eventId),
  });
  const sessions = React.useMemo(() => slotsQuery.data ?? [], [slotsQuery.data]);

  React.useEffect(() => {
    if (!draft.eventId || wizard.savedAt == null) return;
    void queryClient.invalidateQueries({ queryKey: ['event-slots', draft.eventId] });
  }, [draft.eventId, wizard.savedAt, queryClient]);

  const [step, setStep] = React.useState<StepId>('basics');
  const [previewOpen, setPreviewOpen] = React.useState(false);

  // The pinned action bar (and, on phones, the tab bar under it) covers the
  // bottom edge of the page. A browser scrolling a focused field into view
  // parks it at that edge — straight behind the bar — so somebody tabbing down
  // the form lands on a field they cannot see. Reserving scroll padding for the
  // length of the visit keeps focus, and anchors, clear of it. WCAG 2.4.11.
  React.useEffect(() => {
    const root = document.documentElement;
    root.style.scrollPaddingBottom = '7.5rem';
    return () => {
      root.style.scrollPaddingBottom = '';
    };
  }, []);

  const livePreviewContent = React.useMemo(() => ({ slots: sessions }), [sessions]);
  // The mobile preview is the real preview page in a 390px iframe (so the
  // breakpoints are a phone's), kept in step with the draft through storage events.
  const previewEventId = existing?.event.id ?? (draft.eventId || null);
  const mobilePreviewSrc = `/dashboard/events/preview?embed=1${
    previewEventId ? `&eventId=${encodeURIComponent(previewEventId)}` : ''
  }`;

  /**
   * PREVIEW OPENS A TAB, with an inline drawer fallback if popups are blocked.
   *
   * Flushes the current draft synchronously to `localStorage` before opening
   * so unsaved keystrokes appear immediately. Uses `existing?.event.id ??
   * draft.eventId` so an auto-saved or newly saved draft resolves via its event
   * id (and falls back to backend loading on `/dashboard/events/preview`).
   */
  const openPreview = () => {
    const targetEventId = existing?.event.id ?? (draft.eventId || null);
    if (user) {
      try {
        window.localStorage.setItem(draftStorageKey(user.id, targetEventId), JSON.stringify(draft));
      } catch {
        // Blocked or full storage — `/dashboard/events/preview?eventId=...`
        // still falls back to loading saved events from the API.
      }
    }
    const query = targetEventId ? `?eventId=${encodeURIComponent(targetEventId)}` : '';
    const opened = window.open(`/dashboard/events/preview${query}`, '_blank');
    if (opened) {
      opened.opener = null;
    } else {
      // Mobile browsers and strict popup blockers return null; show the
      // built-in preview sheet instead of doing nothing.
      setPreviewOpen(true);
    }
  };

  const [posterFile, setPosterFile] = React.useState<File | null>(null);
  const [publishing, setPublishing] = React.useState(false);
  // Guards the submit itself, not its appearance. `publishing` disables the
  // button one render late, which two fast clicks beat; this ref is checked
  // and set synchronously in the same tick.
  const submitting = React.useRef(false);
  // The THROWN value, not a message: `describePublishFailure` reads the
  // backend's machine `code` and `details` to turn a refusal into a
  // destination, and a pre-flattened string has already discarded both.
  const [publishError, setPublishError] = React.useState<unknown>(null);

  const serverSlotsForValidation = draft.eventId && slotsQuery.isSuccess ? sessions : undefined;
  const issues = React.useMemo(
    () => validate(draft, new Date(), serverSlotsForValidation),
    [draft, serverSlotsForValidation],
  );
  const [attemptedAll, setAttemptedAll] = React.useState(false);
  const [attemptedPhases, setAttemptedPhases] = React.useState<Set<PhaseId>>(() => new Set());
  const markAttempted = React.useCallback((targetPhase?: PhaseId) => {
    if (!targetPhase) {
      setAttemptedAll(true);
      return;
    }
    setAttemptedPhases((prev) => {
      if (prev.has(targetPhase)) return prev;
      const next = new Set(prev);
      next.add(targetPhase);
      return next;
    });
  }, []);
  const shownIssues = React.useMemo(
    () =>
      issues.filter(
        (issue) =>
          issue.kind !== 'required' ||
          attemptedAll ||
          Boolean(draft.eventId) ||
          attemptedPhases.has(phaseOf(issue.step)),
      ),
    [attemptedAll, attemptedPhases, draft.eventId, issues],
  );
  const checklist = React.useMemo(
    () => checklistItems(draft, issues, missingForSave(draft), orgs),
    [draft, issues, orgs],
  );
  const missingTiersError =
    !coHostEditing && draft.tiers.length === 0 && (attemptedAll || attemptedPhases.has('tickets'))
      ? 'Add at least one ticket type before continuing.'
      : undefined;
  const missingPosterError =
    !coHostEditing && !draft.posterUrl && (attemptedAll || attemptedPhases.has('media'))
      ? POSTER_BLOCKER
      : undefined;
  // The marks follow what the organiser can SEE: a required field they have not
  // reached yet is "to do", not a red alert on a form nobody has touched.
  const status = React.useMemo(() => {
    const base = stepStatus(draft, shownIssues);
    if (missingTiersError) base.tickets = 'error';
    if (missingPosterError) base.media = 'error';
    return base;
  }, [draft, shownIssues, missingTiersError, missingPosterError]);
  const percent = completion(draft);

  const tierIssues = React.useMemo(() => {
    const map = new Map<string, string[]>();
    for (const issue of issues) {
      if (issue.step !== 'tickets') continue;
      map.set(issue.field, [...(map.get(issue.field) ?? []), issue.message]);
    }
    return map;
  }, [issues]);

  // THE STEP STILL DECIDES EVERYTHING; the PHASE is what is navigated.
  //
  // `step` is unchanged — it is the key of `Issue.step`, of `stepStatus`, and
  // of Review's jump. What changed is that the tracker, Next and Previous work
  // in phases, and the screen renders every member of the current one stacked.
  const phase = phaseOf(step);
  const index = phaseIndex(phase);
  const current = phaseAt(phase);
  const previous = PHASES[index - 1];
  const next = PHASES[index + 1];

  const phaseTroubles = React.useCallback(
    (targetPhaseId: PhaseId) => {
      const targetPhase = phaseAt(targetPhaseId);
      const scope = new Set<string>(targetPhase.members);
      const result = issues
        .filter((issue) => scope.has(issue.step))
        .map((issue) => ({ field: issue.field, message: issue.message, step: issue.step }));
      if (
        targetPhaseId === 'where' &&
        draft.schedule.selectedDates.length === 0 &&
        !result.some((item) => item.field === 'selectedDates')
      ) {
        result.push({
          step: 'schedule',
          field: 'selectedDates',
          message: 'Select at least one event date and configure its session.',
        });
      }
      if (targetPhaseId === 'tickets' && !coHostEditing && draft.tiers.length === 0) {
        result.push({
          step: 'tickets',
          field: 'tiers',
          message: 'Add at least one ticket type.',
        });
      }
      if (targetPhaseId === 'media' && !coHostEditing && !draft.posterUrl) {
        result.push({
          step: 'media',
          field: 'poster',
          message: POSTER_BLOCKER,
        });
      }
      return result;
    },
    [
      issues,
      coHostEditing,
      draft.tiers.length,
      draft.posterUrl,
      draft.schedule.selectedDates.length,
    ],
  );

  const phaseBodyRef = React.useRef<HTMLDivElement>(null);
  const skipTopScrollRef = React.useRef(false);
  const prevPhaseRef = React.useRef<PhaseId | null>(null);
  const moveToStep = React.useCallback(
    (target: StepId) => {
      skipTopScrollRef.current = false;
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      setStep(target);
    },
    [setStep],
  );

  const focusFirstInvalid = React.useCallback(() => {
    window.requestAnimationFrame(() => {
      const firstInvalid = document.querySelector<HTMLElement>(
        '[aria-invalid="true"], [data-invalid="true"]',
      );
      if (!firstInvalid) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      firstInvalid.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      if (typeof firstInvalid.focus === 'function') firstInvalid.focus({ preventScroll: true });
    });
  }, []);

  /**
   * Block forward navigation when the current step has validation failures,
   * reveal required field errors, highlight them, and focus the first invalid
   * field.
   */
  const goForward = React.useCallback(
    (target: StepId) => {
      const trouble = phaseTroubles(phase);
      if (trouble.length > 0) {
        markAttempted(phase);
        toast({
          variant: 'warning',
          title: `${current.label} needs attention`,
          description: trouble
            .slice(0, 3)
            .map((issue) => issue.message)
            .join(' · '),
        });
        focusFirstInvalid();
        return;
      }
      moveToStep(target);
    },
    [phaseTroubles, phase, markAttempted, current.label, toast, focusFirstInvalid, moveToStep],
  );

  const selectPhase = React.useCallback(
    (targetPhaseId: PhaseId) => {
      const targetIdx = phaseIndex(targetPhaseId);
      if (targetIdx <= index) {
        moveToStep(firstMemberStep(phaseAt(targetPhaseId)));
        return;
      }
      for (const candidate of PHASES.slice(index, targetIdx)) {
        const trouble = phaseTroubles(candidate.id);
        if (trouble.length > 0) {
          markAttempted(candidate.id);
          if (candidate.id !== phase) {
            setStep(firstMemberStep(candidate));
          }
          toast({
            variant: 'warning',
            title: `${candidate.label} needs attention`,
            description: trouble
              .slice(0, 3)
              .map((issue) => issue.message)
              .join(' · '),
          });
          focusFirstInvalid();
          return;
        }
      }
      moveToStep(firstMemberStep(phaseAt(targetPhaseId)));
    },
    [index, phase, phaseTroubles, markAttempted, setStep, moveToStep, toast, focusFirstInvalid],
  );

  /**
   * ONE MEMBER OF THE CURRENT PHASE.
   *
   * A switch rather than a lookup table, because every branch takes a
   * different set of props and a table would either widen them all to one
   * union or lose the compiler's check that Media gets `posterFile` and
   * Tickets gets `sessions`.
   *
   * This is the SAME eight components the eight-step wizard rendered. Nothing
   * was rewritten to collapse the steps — they were grouped.
   */
  const renderMember = (member: PhaseMember) => {
    switch (member) {
      case 'basics':
        return <BasicsStep draft={draft} update={update} issues={shownIssues} />;
      case 'venue':
        return <VenueStep draft={draft} update={update} issues={shownIssues} />;
      case 'media':
        return (
          <MediaStep
            draft={draft}
            onPoster={onPoster}
            posterFile={posterFile}
            save={save}
            missingPosterError={missingPosterError}
          />
        );
      case 'details':
        return <DetailsStep draft={draft} update={update} issues={shownIssues} />;
      case 'coupons':
        return <CouponsStep draft={draft} update={update} save={save} />;
      case 'schedule':
        return <ScheduleStep draft={draft} update={update} issues={shownIssues} save={save} />;
      case 'tickets':
        return (
          <div className="flex flex-col gap-block">
            <header className="flex flex-col gap-1.5">
              <h2 className="text-h3">Tickets</h2>
            </header>
            {draft.tiers.length > 0 ? <TicketTotals tiers={draft.tiers} /> : null}
            {seatedTiers ? null : (
              <TicketBuilder
                tiers={draft.tiers}
                onChange={setTiers}
                issues={tierIssues}
                sessions={sessions}
                scheduleDates={draft.schedule.selectedDates}
                scheduleDuration={draft.schedule.durationType}
                scheduleSessionMode={draft.schedule.sessionMode}
                fallbackStartAt={draft.startsAt}
                missingError={missingTiersError}
              />
            )}
            <SeatingPanel
              eventId={draft.eventId}
              gaps={createGaps(draft)}
              venue={draft.venue}
              city={draft.city}
              placeId={draft.placeId}
              onTiers={setTiers}
              onSeated={setSeatedTiers}
            />
            <AccessPanel draft={draft} update={update} save={save} />
            <CoHostPanel eventId={draft.eventId} />
            {seatedTiers ? (
              <>
                <p className="text-body-sm text-muted-foreground">
                  Each seating section is its own ticket type, priced above.
                </p>
                <SeatedGenderPrices tiers={draft.tiers} onChange={setTiers} />
              </>
            ) : null}
          </div>
        );
      case 'seo':
        return <SeoStep draft={draft} update={update} issues={shownIssues} />;
      case 'review':
      default:
        return (
          <ReviewStep
            draft={draft}
            issues={issues}
            onJump={jumpToStep}
            onPublish={() => void publish()}
            publishing={publishing}
            publishError={publishError}
            organizationName={orgs.find((org) => org.id === draft.organizationId)?.name ?? ''}
            organizations={orgs}
            saveState={wizard.state}
            saveError={wizard.error}
            onSaveNow={() => void wizard.saveNow()}
            eventStatus={eventQuery.data?.status}
          />
        );
    }
  };

  /**
   * REVIEW'S "TAKE ME TO THE PROBLEM", ACROSS A PHASE BOUNDARY.
   *
   * Setting the step switches the phase (`phaseOf` decides which), but the
   * form being pointed at is one of five on that screen — so the scroll is
   * what actually finishes the job. It runs on the NEXT frame because the
   * target section does not exist until the new phase has rendered.
   *
   * `smooth` unless the reader asked for less motion: a scroll they did not
   * initiate, jumping a screen's height, is exactly the class of movement
   * `prefers-reduced-motion` is about.
   */
  const jumpToStep = React.useCallback(
    (target: StepId) => {
      skipTopScrollRef.current = true;
      setStep(target);
      window.requestAnimationFrame(() => {
        const node = document.getElementById(memberAnchor(target));
        if (!node) return;
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        node.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      });
    },
    [setStep],
  );

  React.useEffect(() => {
    if (prevPhaseRef.current === null) {
      prevPhaseRef.current = phase;
      return;
    }
    if (prevPhaseRef.current === phase) return;
    prevPhaseRef.current = phase;
    if (skipTopScrollRef.current) {
      skipTopScrollRef.current = false;
      return;
    }
    const scrollToFirstField = () => {
      const container = phaseBodyRef.current;
      if (!container) return;
      const target =
        container.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not(.sr-only):not([disabled]), textarea:not([disabled]), select:not([disabled]), [role="combobox"]:not([disabled])',
        ) ?? container.querySelector<HTMLElement>('button:not([disabled]), section');
      if (!target) return;
      target.scrollIntoView({ behavior: 'instant', block: 'center' });
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) {
        target.focus({ preventScroll: true });
      }
    };
    scrollToFirstField();
    const raf = window.requestAnimationFrame(scrollToFirstField);
    return () => window.cancelAnimationFrame(raf);
  }, [phase]);

  /**
   * Keyboard shortcuts.
   *
   * ⌘Z / ⇧⌘Z  undo, redo — skipped while a text field has focus, so the
   *           browser's own per-field undo still works, which is what someone
   *           mid-sentence actually means by ⌘Z.
   * ⌘S        save now. Bound because people press it regardless, and the
   *           browser's "save this page" dialogue is a worse answer than a
   *           flush of the autosave that was going to run anyway.
   * ⌥← / ⌥→   previous / next step. Alt rather than plain arrows, which belong
   *           to whatever field has focus.
   */
  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      const mod = event.metaKey || event.ctrlKey;

      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void wizard.saveNow();
        return;
      }
      if (mod && event.key.toLowerCase() === 'z' && !typing) {
        event.preventDefault();
        if (event.shiftKey) wizard.redo();
        else wizard.undo();
        return;
      }
      if (event.altKey && event.key === 'ArrowLeft' && previous) {
        event.preventDefault();
        moveToStep(firstMemberStep(previous));
        return;
      }
      if (event.altKey && event.key === 'ArrowRight' && next) {
        event.preventDefault();
        goForward(firstMemberStep(next));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [wizard, previous, next, goForward, moveToStep]);

  /**
   * The close guard.
   *
   * Only while a save is genuinely outstanding — `dirty`, `saving` or a failed
   * `error`. A blanket guard on every visit is the dialogue everyone learns to
   * dismiss without reading, which is how it stops protecting anything. Note
   * the local copy survives regardless; what this protects is the round trip,
   * and the un-uploaded cover file, which cannot be serialised.
   */
  React.useEffect(() => {
    const risky = wizard.state === 'dirty' || wizard.state === 'saving' || wizard.state === 'error';
    if (!risky) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [wizard.state]);

  const onPoster = (file: File | null) => {
    // Revoke the previous blob before replacing it, or every re-pick leaks the
    // old one for the lifetime of the tab.
    if (draft.posterUrl.startsWith('blob:')) URL.revokeObjectURL(draft.posterUrl);
    setPosterFile(file);
    wizard.setPoster(file);
    update({ posterUrl: file ? URL.createObjectURL(file) : '' });
  };

  const publish = async () => {
    markAttempted();
    // A REF, not the `publishing` state, is what makes this safe to press
    // twice. `setPublishing(true)` only disables the button on the NEXT
    // render, so two fast clicks both get past a state check and fire two
    // submits — the same trailing-state bug the ticket stepper had, on a
    // lifecycle transition instead of a quantity. The second request used to
    // be refused with "this one is 'pending_review'" and rendered in red, on
    // the screen of somebody whose event had just been submitted correctly.
    if (submitting.current) return;
    submitting.current = true;
    setPublishing(true);
    setPublishError(null);
    try {
      const published = await wizard.publish();
      void invalidate();
      router.push(`/dashboard/events?event=${published.id}`);
    } catch (thrown) {
      // ALREADY SUBMITTED IS NOT A FAILURE. If the refusal only says the event
      // is already in the review queue (or already live), the organizer has
      // the outcome they pressed for — finish the way a success finishes:
      // clear the local draft, refresh the lists and go to the dashboard. The
      // wizard keeps no server truth of its own, so a restored page or a
      // second tab can genuinely arrive here with a stale idea of the status.
      const failure = describePublishFailure(thrown);
      if (failure.alreadyDone) {
        // `reset` and not just a navigation: it clears the STORED draft, so
        // returning here (Back, bfcache, a bookmarked /new) opens a fresh form
        // instead of a finished event with an armed Submit button.
        wizard.reset();
        void invalidate();
        router.push('/dashboard/events');
        return;
      }
      // The THROWN value, not its message: `describePublishFailure` needs the
      // `code` and `details` to turn a refusal into a destination.
      setPublishError(thrown);
      setPublishing(false);
      submitting.current = false;
    }
  };

  /**
   * A failed list is NOT "you have no organisations".
   *
   * Before this branch, an error and an empty list rendered the same panel, so
   * a dropped request told an organizer who runs three companies to go and
   * create one. The two states have different causes and different actions, so
   * they get different screens.
   */
  if (organizationsQuery.isError) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-stack-lg py-section text-center">
        <h2 className="text-h3">Could not load your organisations</h2>
        <p className="text-body-sm text-muted-foreground">Your draft is safe on this device.</p>
        <Button
          onClick={() => void organizationsQuery.refetch()}
          loading={organizationsQuery.isFetching}
          leftIcon={<RefreshCw className="size-4" aria-hidden />}
        >
          Try again
        </Button>
      </div>
    );
  }

  // ── AN EVENT THAT CANNOT BE LOADED IS NOT AN EMPTY FORM ────────────────
  //
  // The organizer tier read answers 404 for an event that is not theirs AND
  // for one that does not exist — the same answer on purpose, so it cannot be
  // used to test whether an id is real. Falling through to the wizard here
  // would render a blank create form at an edit URL and then autosave it as a
  // NEW event, which is the worst available outcome.
  if (needsSource && (eventQuery.isError || editTiersQuery.isError)) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-stack-lg py-section text-center">
        <h2 className="text-h3">That event is not available</h2>
        <p className="text-body-sm text-muted-foreground">
          It may have been removed, or it belongs to another organiser.
        </p>
        <Button asChild>
          <Link href="/dashboard/events">Back to your events</Link>
        </Button>
      </div>
    );
  }

  if (!organizationsQuery.isSuccess || !wizard.hydrated) {
    return <WizardSkeleton />;
  }

  if (orgs.length === 0) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-stack-lg py-section text-center">
        <h2 className="text-h3">You need an organisation first</h2>
        <p className="text-body-sm text-muted-foreground">It is what receives the payouts.</p>
        <Button asChild>
          <Link href="/dashboard">Back to the dashboard</Link>
        </Button>
      </div>
    );
  }

  // A co-host edits on the flat form: it is the one that hides tickets, coupons
  // and publishing, which stay with the host.
  if (layout === 'single' || coHostEditing) {
    const failure = publishError ? describePublishFailure(publishError) : null;
    return (
      <FlatFormContext.Provider value>
        <div data-wizard-root="" className="mx-auto flex w-full max-w-3xl flex-col gap-block-lg">
          <div className="flex flex-wrap items-center gap-stack">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/dashboard/events">
                <ArrowLeft className="size-4" aria-hidden />
                Events
              </Link>
            </Button>
            <SaveBadge state={wizard.state} error={wizard.error} savedAt={wizard.savedAt} />
            {editing && draft.eventId && !coHostEditing ? (
              <Button variant="outline" size="sm" className="ml-auto" asChild>
                <Link
                  href={`/dashboard/events/new?from=${encodeURIComponent(draft.eventId)}`}
                  title="Start a new event pre-filled from this one — nothing is saved yet"
                >
                  <CopyPlus className="size-4" aria-hidden />
                  Clone event
                </Link>
              </Button>
            ) : null}
          </div>

          <header className="flex flex-col items-center gap-1 text-center">
            <h2 className="text-h1 font-extrabold tracking-tight">
              {editing ? 'Edit event' : 'Create event'}
            </h2>
            <p className="text-body-sm text-muted-foreground">
              Everything for your event on one page. Your draft saves as you go.
            </p>
          </header>

          <div className="flex flex-col gap-block-lg">
            {coHostEditing ? (
              <p
                role="note"
                className="rounded-xl border border-border bg-muted px-card py-3 text-body-sm"
              >
                You are helping run this event. You can change its details; tickets, prices,
                publishing and the access code stay with the host.
              </p>
            ) : null}
            {SINGLE_PAGE_ORDER.filter(
              (member) => !(coHostEditing && (member === 'tickets' || member === 'coupons')),
            ).map((member) => (
              <section
                key={member}
                id={memberAnchor(member)}
                className="scroll-mt-20 rounded-3xl border border-border bg-surface p-card-lg shadow-sm sm:p-6"
              >
                {renderMember(member)}
              </section>
            ))}

            {failure ? (
              <p
                role="alert"
                className="rounded-xl border border-border bg-muted px-card py-3 text-body-sm"
              >
                {failure.message}
              </p>
            ) : null}

            {/* The form's only actions, exactly three: keep it, look at it,
                send it. At the END of the form, not pinned over it: a sticky
                bar covered the fields being edited on a phone, and the draft
                autosaves anyway. Bottom padding clears the mobile tab bar. */}
            {coHostEditing ? null : <PublishChecklist items={checklist} onJump={jumpToStep} />}
            <SaveBadge state={wizard.state} error={wizard.error} savedAt={wizard.savedAt} />
            <div className="flex flex-col gap-3 pb-24 pt-2 sm:flex-row sm:pb-0">
              <Button
                variant="outline"
                size="lg"
                className="border-2 text-body font-semibold sm:flex-1"
                onClick={() => {
                  markAttempted();
                  manualSaveRef.current = true;
                  void wizard.saveNow();
                }}
              >
                Save draft
              </Button>
              <Button
                variant="outline"
                size="lg"
                className="border-2 text-body font-semibold sm:flex-1"
                onClick={openPreview}
              >
                Preview event
              </Button>
              {coHostEditing ? null : (
                <Button
                  size="lg"
                  className="text-body font-bold sm:flex-[1.4]"
                  loading={publishing}
                  onClick={() => void publish()}
                >
                  Create event
                </Button>
              )}
            </div>
          </div>
        </div>
      </FlatFormContext.Provider>
    );
  }

  return (
    <div data-wizard-root="" className="flex scroll-mt-20 flex-col gap-stack-lg">
      <div className="flex flex-wrap items-center gap-stack">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/dashboard/events">
            <ArrowLeft className="size-4" aria-hidden />
            Events
          </Link>
        </Button>

        <SaveBadge state={wizard.state} error={wizard.error} savedAt={wizard.savedAt} />

        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Undo"
            title="Undo"
            onClick={wizard.undo}
            disabled={!wizard.canUndo}
          >
            <Undo2 className="size-4" aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Redo"
            title="Redo"
            onClick={wizard.redo}
            disabled={!wizard.canRedo}
          >
            <Redo2 className="size-4" aria-hidden />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={openPreview}
            leftIcon={<Eye className="size-4" aria-hidden />}
          >
            Preview
          </Button>
        </div>
      </div>

      <div className="grid gap-block xl:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-block-lg">
            <header className="flex flex-col gap-stack">
              <p className="flex flex-wrap items-center gap-2 text-caption">
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 font-semibold uppercase tracking-wide text-primary">
                  Step {index + 1} of {PHASES.length}
                </span>
                <span className="text-muted-foreground">{current.label}</span>
              </p>
              <h2 className="text-h2 font-bold tracking-tight">{current.title}</h2>
              <p className="text-body-sm text-muted-foreground">{current.hint}</p>
            </header>

            <StepTracker current={phase} status={status} percent={percent} onSelect={selectPhase} />

            {/* ── THE PHASE, AS A STACK ────────────────────────────────────
                Every member of the current phase renders at once, in the order
                `PHASES` lists them, each already a set of closed-by-default
                accordions. So Step 1 is five headings and no open fields, not
                five screens — which is the whole point of collapsing eight
                steps into three.

                `key={phase}` on the stack is what makes moving between phases
                a real unmount: without it React reconciles five `<section>`s
                into three and keeps the open/closed state of whichever
                accordions happen to line up, so Schedule would open already
                expanded because Basics was. The key also restarts the
                transition, which is what the fade is attached to. */}
            <div
              key={phase}
              ref={phaseBodyRef}
              className="flex flex-col gap-block-lg duration-base animate-in fade-in-0 slide-in-from-bottom-1 motion-reduce:animate-none"
            >
              <FlatFormContext.Provider value>
                {current.members.map((member) => (
                  // A landmark per member, so Review's checklist can scroll to
                  // the exact form. Review draws its own cards; every other
                  // member is a card of open fields, as in the design.
                  <section
                    key={member}
                    id={memberAnchor(member)}
                    className={cn(
                      'scroll-mt-20',
                      member !== 'review' &&
                        'rounded-2xl border border-border bg-surface p-3.5 shadow-sm sm:rounded-3xl sm:p-6',
                    )}
                  >
                    {renderMember(member)}
                  </section>
                ))}
              </FlatFormContext.Provider>
            </div>

            {/* The step footer. `Next` is the ONE filled pill on the screen and
                it never moves, so the forward path is a fixed target rather
                than something to look for. `Previous` is a ghost: it is an
                escape hatch, not a competing action. On Review there is no
                `next`, which is what frees the fill for Submit. */}
            <nav className="flex items-center justify-between gap-stack border-t border-border pt-stack-lg">
              {previous ? (
                <Button
                  variant="ghost"
                  onClick={() => moveToStep(firstMemberStep(previous))}
                  leftIcon={<ArrowLeft className="size-4" aria-hidden />}
                >
                  Back
                </Button>
              ) : (
                <span />
              )}
              {next ? (
                // `hidden sm:inline-flex`: below `sm` the forward action moves
                // into the pinned action bar, where it is reachable without
                // scrolling to the end of a very long form. Exactly one of the
                // two is rendered at any width — see `action-bar.tsx`.
                <Button
                  onClick={() => goForward(firstMemberStep(next))}
                  rightIcon={<ArrowRight className="size-4" aria-hidden />}
                  className="hidden sm:inline-flex"
                >
                  Continue to {next.label}
                </Button>
              ) : null}
            </nav>

            {/* ── THE PERSISTENT ACTION BAR ───────────────────────────────
                Last child of the editing column, and `sticky bottom-0` rather
                than `fixed`, so it floats over the form while there is page
                below it and then comes to rest in flow at the end — the final
                field and the step footer's Next are never permanently
                underneath it, and nothing needs a spacer kept in step with the
                bar's height by hand.

                It repeats the save state that already sits beside the back
                link at the top of the page. That is deliberate: on Tickets,
                Media and Details the top of the page is a thousand pixels
                above whatever somebody is typing, so at the moment they finish
                a tier and wonder whether it is stored, the answer was
                off-screen. Both narrations come from `saveSummary`, so they
                cannot drift into two vocabularies for one fact. */}
            <WizardActionBar
              state={wizard.state}
              error={wizard.error}
              savedAt={wizard.savedAt}
              onSaveDraft={() => void wizard.saveNow()}
              onPreview={openPreview}
              previewOpen={previewOpen}
              forward={
                next
                  ? {
                      label: `Next: ${next.short}`,
                      onClick: () => goForward(firstMemberStep(next)),
                    }
                  : null
              }
            />
          </div>
        </div>

        <aside className="hidden xl:block">
          <div className="sticky top-20">
            <LivePreview
              draft={draft}
              organizationName={orgs.find((org) => org.id === draft.organizationId)?.name ?? ''}
              content={livePreviewContent}
              mobileSrc={mobilePreviewSrc}
            />
          </div>
        </aside>
      </div>

      {previewOpen ? (
        <div className="fixed inset-x-0 bottom-0 z-drawer max-h-[80dvh] overflow-y-auto rounded-t-2xl border-t border-border bg-surface p-card shadow-xl xl:hidden">
          <div className="mx-auto mb-stack h-1.5 w-12 rounded-full bg-border-strong" aria-hidden />
          <LivePreview
            draft={draft}
            organizationName={orgs.find((org) => org.id === draft.organizationId)?.name ?? ''}
            content={livePreviewContent}
            mobileSrc={mobilePreviewSrc}
          />
          <Button
            variant="outline"
            onClick={() => setPreviewOpen(false)}
            className="mt-stack-lg w-full"
          >
            Close preview
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * CAPACITY AND GROSS POTENTIAL, from the tiers as configured.
 *
 * Both are arithmetic over what the organiser typed (`priceSummary`), never a
 * stored or assumed figure. "Gross potential" is every ticket sold at its
 * listed price — a ceiling, not revenue — and the label says so, because
 * nothing has sold on a draft and a projection read as earnings is a false
 * claim. No fees, tax or payout are shown: none is computed here.
 */
function TicketTotals({ tiers }: { tiers: Draft['tiers'] }) {
  const summary = priceSummary(tiers);
  return (
    <dl className="grid grid-cols-3 gap-stack rounded-2xl border border-border bg-muted/40 px-card py-3">
      <div className="min-w-0">
        <dt className="text-caption text-muted-foreground">Ticket types</dt>
        <dd className="text-body font-semibold tabular-nums">{tiers.length}</dd>
      </div>
      <div className="min-w-0">
        <dt className="text-caption text-muted-foreground">Capacity</dt>
        <dd className="text-body font-semibold tabular-nums">{summary.capacity}</dd>
      </div>
      <div className="min-w-0">
        <dt className="text-caption text-muted-foreground">Gross potential</dt>
        <dd className="truncate text-body font-semibold tabular-nums">
          {formatMoney(summary.potentialMinor)}
        </dd>
      </div>
      <p className="col-span-3 text-caption text-muted-foreground">
        Gross potential is the maximum ticket revenue before fees, taxes, and discounts.
      </p>
    </dl>
  );
}

/**
 * The save indicator.
 *
 * Deliberately a quiet inline badge and never a toast. Autosave fires every
 * couple of seconds; a toast per save would be an interruption every time
 * someone pauses typing, which is the exact opposite of reassurance.
 *
 * Every tone below is a `*-subtle-foreground` token rather than the solid fill
 * of the same name. `text-warning` was 2.15:1 on the white canvas — the offline
 * warning, which is the one line here somebody genuinely needs to read, was the
 * least readable thing in the toolbar. Amber is a FILL; amber TEXT comes from
 * the tint's partner ink, which is 7.70:1.
 */
function SaveBadge({
  state,
  error,
  savedAt,
}: {
  state: SaveState;
  error: string | null;
  savedAt: number | null;
}) {
  const [, tick] = React.useReducer((count: number) => count + 1, 0);
  React.useEffect(() => {
    // Re-render once a minute so "saved just now" ages into "saved 3m ago"
    // rather than staying frozen at the moment of the last keystroke.
    const timer = setInterval(tick, 60_000);
    return () => clearInterval(timer);
  }, []);

  // ── ONE SOURCE FOR THE SENTENCE, TWO PLACES THAT SHOW IT ──────────────
  // This used to hold its own copy of the six labels, tones and icons, and the
  // action bar at the foot of the column now shows the same fact. Two
  // hand-maintained copies of "what the save is doing" is how one of them ends
  // up saying "Saved" while the other says "Could not save".
  const shown = saveSummary(state, error, savedAt);

  return (
    <p
      role="status"
      aria-live="polite"
      className={cn('inline-flex min-w-0 items-center gap-1.5 text-caption', shown.tone)}
    >
      {shown.icon}
      <span className="truncate">{shown.label}</span>
    </p>
  );
}

/**
 * Content-shaped skeleton: the same three columns, the same eight rail rows and
 * the same control heights the real wizard resolves to, so nothing jumps when
 * the organisations query lands.
 */
function WizardSkeleton() {
  return (
    <div className="grid gap-block lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_21rem]">
      <div className="flex flex-col gap-1">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-control w-full rounded-xl" />
        ))}
      </div>
      <div className="flex flex-col gap-stack-lg">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-control w-full rounded-md" />
        <Skeleton className="h-32 w-full rounded-md" />
      </div>
      <div className="hidden xl:block">
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
      <span className="sr-only">Loading the event wizard…</span>
    </div>
  );
}
