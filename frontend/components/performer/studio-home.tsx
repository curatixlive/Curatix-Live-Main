'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Headset,
  Sparkles,
} from 'lucide-react';
import { profileState, useAct, useReadiness } from '@/lib/performer/studio';
import { ErrorState, Skeleton, StatusPill } from '@/components/organizer/primitives';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';

/**
 * The studio's front page.
 *
 * Hire a Band is admin-mediated, so there are no leads, quotes or bookings to
 * count here. What a performer can act on is their own profile: this page
 * shows what needs doing to it, and says plainly how requests reach them.
 * "Needs you" is a stack of full-width rows and each one IS its action; an
 * empty one is the good outcome.
 */
export function StudioHome({ performerId }: { performerId: string }) {
  const act = useAct(performerId);
  const readiness = useReadiness(performerId);

  if (act.isError) {
    return (
      <ErrorState
        message="Could not load this act."
        onRetry={() => void act.refetch()}
        className="rounded-xl border border-border bg-surface"
      />
    );
  }

  if (act.isPending) {
    return (
      <div className="flex flex-col gap-block">
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    );
  }

  const state = profileState(act.data);
  const problems = readiness.data?.problems ?? [];

  return (
    <div className="flex flex-col gap-section">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-h2">{act.data.stage_name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
            <StatusPill tone={state.tone}>{state.label}</StatusPill>
            {act.data.verified_level === 'verified' ? (
              <span className="inline-flex items-center gap-1 text-caption text-primary">
                <BadgeCheck className="size-3.5" aria-hidden />
                Verified organiser
              </span>
            ) : null}
            {act.data.is_featured ? (
              <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
                <Sparkles className="size-3.5" aria-hidden />
                Featured on the landing page
              </span>
            ) : null}
          </p>
        </div>

        <Button asChild variant="outline">
          <Link href={`/studio/${performerId}/preview`}>
            See your public profile
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        </Button>
      </header>

      <NeedsYou
        performerId={performerId}
        state={state}
        problems={problems}
      />

      <section
        aria-labelledby="studio-requests-title"
        className="flex items-start gap-3 rounded-xl border border-border bg-surface p-card shadow-sm"
      >
        <span
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-muted"
          aria-hidden
        >
          <Headset className="size-4 text-muted-foreground" />
        </span>
        <div className="min-w-0">
          <h2 id="studio-requests-title" className="text-body-sm font-medium">
            Customer requests go through the Curatix team
          </h2>
          <p className="text-caption text-muted-foreground">
            If a request fits you, we contact you directly. Keep your profile complete and your
            photos fresh so we can suggest you.{' '}
            <Link
              href={`/studio/${performerId}/leads`}
              className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              How it works
            </Link>
          </p>
        </div>
      </section>
    </div>
  );
}

/**
 * "What needs you", and an empty one is the good outcome.
 *
 * It gets a calm all-clear that NAMES what was checked, rather than an apology
 * or a manufactured task. A panel that always has something in it is a panel
 * people stop reading within a week.
 */
function NeedsYou({
  performerId,
  state,
  problems,
}: {
  performerId: string;
  state: ReturnType<typeof profileState>;
  problems: string[];
}) {
  const items: {
    key: string;
    tone: 'critical' | 'warning' | 'info';
    title: string;
    detail: string;
    href: string;
    action: string;
  }[] = [];

  if (state.label === 'Changes needed') {
    items.push({
      key: 'rejected',
      tone: 'critical',
      title: 'Your profile was sent back',
      detail: state.detail,
      href: `/studio/${performerId}/profile`,
      action: 'Fix and resubmit',
    });
  }

  if (problems.length) {
    items.push({
      key: 'incomplete',
      tone: state.label === 'Live' ? 'info' : 'warning',
      title:
        state.label === 'Live'
          ? `${problems.length} thing${problems.length === 1 ? '' : 's'} would strengthen your profile`
          : `${problems.length} thing${problems.length === 1 ? '' : 's'} left before you can submit`,
      detail: problems[0],
      href: `/studio/${performerId}/profile`,
      action: 'Open the profile',
    });
  }

  if (state.label === 'Draft' && problems.length === 0) {
    items.push({
      key: 'submit',
      tone: 'warning',
      title: 'Your profile is ready to submit',
      detail: 'It is complete but still a draft, so nobody can find or book you yet.',
      href: `/studio/${performerId}/profile`,
      action: 'Submit for review',
    });
  }

  if (state.label === 'Paused') {
    items.push({
      key: 'paused',
      tone: 'info',
      title: 'You are paused',
      detail: state.detail,
      href: `/studio/${performerId}/profile`,
      action: 'Resume',
    });
  }

  if (items.length === 0) {
    return (
      <section className="flex items-center gap-3 rounded-xl border border-border bg-surface p-card shadow-sm">
        <span
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-success-subtle"
          aria-hidden
        >
          <CheckCircle2 className="size-4 text-success-subtle-foreground" />
        </span>
        <div className="min-w-0">
          <p className="text-body-sm font-medium">Nothing needs you right now</p>
          <p className="text-caption text-muted-foreground">
            Your profile is live and complete.
          </p>
        </div>
      </section>
    );
  }

  const TONES = {
    critical: 'border-destructive-subtle bg-destructive-subtle text-destructive-subtle-foreground',
    warning: 'border-warning-subtle bg-warning-subtle text-warning-subtle-foreground',
    info: 'border-border bg-surface text-muted-foreground shadow-sm',
  } as const;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-body-sm font-semibold">Needs you</h2>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.key}>
            <Link
              href={item.href}
              className={cn(
                'group flex items-start gap-3 rounded-xl border p-card transition-colors duration-fast',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none',
                TONES[item.tone],
                item.tone === 'info' && 'hover:bg-muted',
              )}
            >
              <div className="min-w-0 flex-1">
                <p className="text-body-sm font-medium text-foreground">{item.title}</p>
                <p className="text-caption">{item.detail}</p>
              </div>
              <span
                className={cn(
                  'mt-0.5 inline-flex shrink-0 items-center gap-1 text-label',
                  'transition-transform duration-fast group-hover:translate-x-0.5',
                  'motion-reduce:transition-none motion-reduce:group-hover:translate-x-0',
                )}
              >
                <span className="hidden sm:inline">{item.action}</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
