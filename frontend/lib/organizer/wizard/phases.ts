import { STEPS, type StepId } from './model';

/**
 * SIX STEPS OVER EIGHT FORMS — the Create Event flow of the approved design.
 *
 * The tracker the organiser navigates is six steps: Event Basics, Audience &
 * Experience, Schedule & Venue, Tickets & Access, Media & Content, Review &
 * Publish. (It was three phases for a while; the design brief asks for six.)
 *
 * ── THE STEP IDS ARE UNTOUCHED, DELIBERATELY ─────────────────────────────
 *
 * `StepId` is not only a tracker label. It is the key of `Issue.step`, of
 * `stepStatus`, of `SERVER_BACKED_STEPS`, and of the Review checklist's
 * "take me to the problem" jump. Collapsing eight ids would make every one of
 * those coarser: an error on the venue would point at a screen holding several
 * forms, and the affordance that makes a long draft fixable — press the failing
 * item, land on the field — would become "land somewhere near it".
 *
 * So this is a GROUPING, not a replacement. Eight forms still validate, still
 * report, still get jumped to; six steps are what an organiser navigates.
 *
 * ── AND THE ORDER INSIDE A STEP IS THE ORDER ON SCREEN ───────────────────
 *
 * A step renders its members stacked. `members` is therefore a running order,
 * not a set: Schedule before Venue (as in the design), Tickets before Coupons.
 */

export type PhaseId = 'basics' | 'audience' | 'where' | 'tickets' | 'media' | 'review';

/**
 * A phase member.
 *
 * Every member except `coupons` is a real `StepId`. Coupons is NOT one, and
 * that is the whole reason this type is a union rather than `StepId[]`: a
 * promo code is not part of the event draft. It has its own endpoint, its own
 * lifecycle, and it can never block a publish — so it has no validation to
 * contribute, no completion percentage to move, and nothing for `Issue.step`
 * to point at. Adding it to `STEPS` to get it on screen would have put a
 * non-step into every one of those records.
 */
export type PhaseMember = StepId | 'coupons';

export type Phase = {
  id: PhaseId;
  /** The step's name, as the tracker and the Continue button say it. */
  label: string;
  /** The tracker's short label, which has to fit six to a phone's width. */
  short: string;
  /** The page heading for the step. */
  title: string;
  /** One line under the heading, for what this step is actually for. */
  hint: string;
  members: readonly PhaseMember[];
};

export const PHASES: readonly Phase[] = [
  {
    id: 'basics',
    label: 'Event Basics',
    short: 'Basics',
    title: 'Event basics',
    // 'seo' is deliberately not a member (owner decision, 8 Dec): the Search
    // appearance form is hidden. The step id, its caps and the draft/patch
    // fields stay, so saved search copy round-trips instead of being blanked.
    hint: 'What the event is called and what it is.',
    members: ['basics'],
  },
  {
    id: 'audience',
    label: 'Audience & Experience',
    short: 'Audience',
    title: 'Audience & experience',
    hint: 'Who it is for, what to expect, and the policies attendees agree to.',
    members: ['details'],
  },
  {
    id: 'where',
    label: 'Schedule & Venue',
    short: 'Schedule',
    title: 'Schedule & venue',
    hint: 'When it runs and where it happens.',
    members: ['schedule', 'venue'],
  },
  {
    id: 'tickets',
    label: 'Tickets & Access',
    short: 'Tickets',
    title: 'Tickets & access',
    hint: 'Ticket types, prices, quantities, access codes, co-hosts and coupons.',
    members: ['tickets', 'coupons'],
  },
  {
    id: 'media',
    label: 'Media & Content',
    short: 'Media',
    title: 'Media & content',
    hint: 'The cover, posters and gallery attendees see first.',
    members: ['media'],
  },
  {
    id: 'review',
    label: 'Review & Publish',
    short: 'Review',
    title: 'Review & publish',
    hint: 'What is still missing, and the button that sends it.',
    members: ['review'],
  },
];

/** The phase a step belongs to. Falls back to the first phase rather than
 *  `undefined`: a caller handed an unknown id is better off at the start of
 *  the wizard than on a screen rendering nothing. */
export function phaseOf(step: StepId): PhaseId {
  return PHASES.find((phase) => phase.members.includes(step))?.id ?? PHASES[0].id;
}

export function phaseAt(id: PhaseId): Phase {
  return PHASES.find((phase) => phase.id === id) ?? PHASES[0];
}

export function phaseIndex(id: PhaseId): number {
  const at = PHASES.findIndex((phase) => phase.id === id);
  return at === -1 ? 0 : at;
}

/**
 * THE WORST NEWS FROM ANY STEP IN THE PHASE.
 *
 * `error` beats `todo` beats `done`, in that order, and the order is the
 * point: a phase whose five forms are four-fifths complete and one-fifth
 * broken must read as broken. Rolling it up the other way — "mostly done" —
 * is how somebody reaches Review and finds a blocker they were shown a green
 * tick for.
 *
 * A phase with no validating members at all (there is none today, but Review
 * is one step away from being one) is `todo` rather than `done`: a tick earned
 * by having nothing to check is a tick that means nothing.
 */
export function phaseStatus(
  phase: Phase,
  status: Record<StepId, 'done' | 'todo' | 'error'>,
): 'done' | 'todo' | 'error' {
  const states = phase.members
    .filter((member): member is StepId => member !== 'coupons')
    .map((member) => status[member]);

  if (!states.length) return 'todo';
  if (states.includes('error')) return 'error';
  return states.every((state) => state === 'done') ? 'done' : 'todo';
}

/**
 * The label a phase member shows above its own group of accordions.
 *
 * Taken from `STEPS` so the names cannot drift from the ones `Issue.step`
 * reports against, with the one non-step spelled out here.
 */
export function memberLabel(member: PhaseMember): string {
  if (member === 'coupons') return 'Coupons';
  return STEPS.find((step) => step.id === member)?.label ?? member;
}

/** The DOM id a phase member's section carries, so Review's checklist can
 *  scroll to the exact form rather than to the top of a phase holding five. */
export const memberAnchor = (member: PhaseMember) => `wizard-${member}`;
