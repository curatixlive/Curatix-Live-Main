'use client';

import * as React from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { StepId } from '@/lib/organizer/wizard/model';
import { PHASES, phaseIndex, phaseStatus, type PhaseId } from '@/lib/organizer/wizard/phases';
import { cn } from '@/lib/utils/cn';

/**
 * THE SIX-STEP TRACKER.
 *
 * One row of six numbered steps with a connector between each, and a progress
 * bar under it, at every width. It replaces the left-hand rail the three-phase
 * wizard used: the organiser shell already owns the left edge with its sidebar,
 * and a second column of navigation beside it is two menus competing for one
 * edge.
 *
 * ── EVERY STEP IS PRESSABLE, INCLUDING THE ONES AHEAD ────────────────────
 *
 * The wizard is local-first and every field autosaves, so filling in tickets
 * before the venue is reasonable; a tracker that refused to move forward would
 * turn a form you can complete in any order into a queue. Publish is the gate,
 * and Review lists every blocker.
 *
 * ── A STEP'S MARK IS THE WORST NEWS FROM ITS FORMS ───────────────────────
 *
 * Error beats unfinished beats done (see `phaseStatus`), so a green tick can
 * never sit over a blocker.
 */
export function StepTracker({
  current,
  status,
  percent,
  onSelect,
  className,
}: {
  current: PhaseId;
  status: Record<StepId, 'done' | 'todo' | 'error'>;
  percent: number;
  onSelect: (id: PhaseId) => void;
  className?: string;
}) {
  const activeIndex = phaseIndex(current);

  return (
    <nav
      aria-label="Create event steps"
      className={cn(
        'rounded-2xl border border-border bg-surface px-1.5 py-3 shadow-sm sm:px-card',
        className,
      )}
    >
      <ol className="flex items-start">
        {PHASES.map((phase, position) => {
          const state = phaseStatus(phase, status);
          const active = current === phase.id;
          const reached = position <= activeIndex;

          return (
            <li key={phase.id} className="relative flex min-w-0 flex-1 justify-center">
              {/* The connector INTO this step, behind the disc so the disc's
                  own fill covers the join. */}
              {position > 0 ? (
                <span
                  aria-hidden
                  className={cn(
                    'absolute right-1/2 top-3.5 -z-10 h-0.5 w-full',
                    'transition-colors duration-slow ease-out motion-reduce:transition-none',
                    reached ? 'bg-primary' : 'bg-border',
                  )}
                />
              ) : null}

              <button
                type="button"
                onClick={() => onSelect(phase.id)}
                aria-current={active ? 'step' : undefined}
                aria-label={`Step ${position + 1}: ${phase.label}${
                  state === 'error' ? ', needs attention' : state === 'done' ? ', complete' : ''
                }`}
                className={cn(
                  'group/step flex w-full min-w-0 flex-col items-center gap-1.5 rounded-lg px-0 py-0.5',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
              >
                <span
                  className={cn(
                    'inline-flex size-7 items-center justify-center rounded-full text-caption font-semibold tabular-nums',
                    'transition-colors duration-slow ease-out motion-reduce:transition-none',
                    state === 'error'
                      ? 'bg-destructive text-destructive-foreground'
                      : active
                        ? 'bg-primary text-primary-foreground ring-4 ring-primary/20'
                        : state === 'done'
                          ? 'bg-success text-success-foreground'
                          : 'border border-border bg-surface text-muted-foreground group-hover/step:border-foreground/40',
                  )}
                  aria-hidden
                >
                  {state === 'error' ? (
                    <AlertTriangle className="size-3.5" />
                  ) : state === 'done' && !active ? (
                    <Check className="size-3.5" />
                  ) : (
                    position + 1
                  )}
                </span>
                <span
                  className={cn(
                    'block max-w-full truncate text-caption',
                    active ? 'font-semibold text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {phase.short}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-3 flex items-center gap-3 px-1.5 sm:px-0">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-base ease-out motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Draft completion"
          />
        </div>
        <span className="text-caption tabular-nums text-muted-foreground">{percent}% complete</span>
      </div>
    </nav>
  );
}
