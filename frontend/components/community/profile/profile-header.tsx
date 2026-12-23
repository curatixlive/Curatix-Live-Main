'use client';

import * as React from 'react';
import {
  BadgeCheck,
  CalendarCheck2,
  MapPin,
  Share2,
  Star,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { FollowButton } from '@/components/community/follow-button';
import { Button } from '@/components/ui/button';
import type { Community } from '@/lib/api/community';
import { CountUp, Entrance, MotionProvider } from '@/lib/motion';
import { cn } from '@/lib/utils/cn';

const CATEGORY_LABEL: Record<string, string> = {
  concerts: 'Concerts',
  comedy: 'Comedy',
  workshops: 'Workshops',
  sports: 'Sports',
  festivals: 'Festivals',
  nightlife: 'Nightlife',
  'food-drink': 'Food & Drink',
  tech: 'Tech',
  other: 'Other',
};

/**
 * The cinematic top of an organiser's profile: a full-bleed cover that drifts
 * in slowly, the logo overlapping its lower edge, the name, and a trust strip.
 *
 * ── THE COVER IS AN OBJECT, THE PAGE IS THE THEME ─────────────────────────
 * The photograph and its scrim are dark in both themes (a picture does not
 * invert); everything below it uses theme tokens, so the name and the strip
 * are always legible against the page.
 *
 * ── THE STRIP SHOWS ONLY WHAT IS TRUE ─────────────────────────────────────
 * Verified status, "since {year}", completed events, followers, rating and
 * verified-review count. A figure with nothing behind it is ABSENT: no
 * "0.0 stars" for somebody nobody has rated, no "0 events" for a new organiser.
 *
 * ── THIS LIVES IN THE LAYOUT ──────────────────────────────────────────────
 * So switching tabs never remounts it: the entrance and the count-ups run once
 * per visit, not once per tab.
 */
export function ProfileHeader({
  org,
  reviews,
  returnTo,
}: {
  org: Community['organization'];
  reviews: Community['reviews'];
  returnTo: string;
}) {
  const [followers, setFollowers] = React.useState(org.follower_count);
  const [shared, setShared] = React.useState<'idle' | 'copied'>('idle');
  const initials = org.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  const sinceYear = new Date(org.member_since).getFullYear();
  const place = org.city.trim();
  const categories = org.categories.map((c) => CATEGORY_LABEL[c]).filter(Boolean);

  const share = async () => {
    const url = typeof window === 'undefined' ? '' : window.location.href;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: org.name, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShared('copied');
      window.setTimeout(() => setShared('idle'), 2000);
    } catch {
      /* cancelled share sheet / blocked clipboard: nothing to report */
    }
  };

  return (
    <MotionProvider>
      <section aria-label={`${org.name} profile header`} className="relative">
        {/* ── COVER ─────────────────────────────────────────────────── */}
        <div className="relative h-64 w-full overflow-hidden bg-ink-950 sm:h-80 lg:h-[26rem]">
          {org.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote organiser media, sized by its frame
            <img
              src={org.cover_url}
              alt=""
              fetchPriority="high"
              className="size-full origin-center animate-ken-burns object-cover will-change-transform motion-reduce:animate-none"
            />
          ) : (
            <div
              aria-hidden
              className="size-full bg-gradient-to-br from-primary/60 via-ink-900 to-ink-950"
            />
          )}
          <div
            aria-hidden
            className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-black/10"
          />
        </div>

        {/* ── IDENTITY ──────────────────────────────────────────────── */}
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <Entrance className="relative -mt-14 flex flex-col gap-5 sm:-mt-16 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
              <span className="inline-flex size-28 shrink-0 items-center justify-center overflow-hidden rounded-3xl bg-secondary text-h3 font-semibold text-secondary-foreground shadow-lg ring-4 ring-background sm:size-32">
                {org.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={org.logo_url} alt="" className="size-full object-cover" />
                ) : (
                  <span aria-hidden>{initials}</span>
                )}
              </span>
              <div className="flex min-w-0 flex-col gap-2 sm:pt-[4.5rem]">
                <h1 className="flex items-center gap-2 text-h2 font-bold tracking-tight sm:text-h1">
                  <span className="min-w-0 break-words">{org.name}</span>
                  {org.verified_level === 'verified' ? (
                    <BadgeCheck
                      className="size-6 shrink-0 text-primary sm:size-7"
                      aria-label="Verified organiser"
                    />
                  ) : null}
                </h1>
                {org.tagline ? (
                  <p className="max-w-prose text-body text-muted-foreground">{org.tagline}</p>
                ) : null}
                {place || categories.length ? (
                  <ul className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
                    {place ? (
                      <li className="inline-flex items-center gap-1">
                        <MapPin className="size-4" aria-hidden />
                        {place}
                      </li>
                    ) : null}
                    {categories.map((label) => (
                      <li
                        key={label}
                        className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-caption font-medium text-foreground"
                      >
                        {label}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:pt-[4.5rem]">
              <FollowButton
                organizationId={org.id}
                initialCount={org.follower_count}
                returnTo={returnTo}
                showCount={false}
                onCount={setFollowers}
              />
              <Button
                variant="outline"
                onClick={share}
                className="gap-1.5"
                aria-label={`Share ${org.name}`}
              >
                <Share2 className="size-4" aria-hidden />
                {shared === 'copied' ? 'Link copied' : 'Share'}
              </Button>
            </div>
          </Entrance>

          {/* ── TRUST STRIP ─────────────────────────────────────────── */}
          <Entrance delay={0.08}>
            <ul
              aria-label={`Facts about ${org.name}`}
              className="mb-6 mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3"
            >
              <TrustItem
                icon={CalendarCheck2}
                value={<span className="tabular-nums">{sinceYear}</span>}
                label="Organiser since"
              />
              {org.completed_events_count > 0 ? (
                <TrustItem
                  icon={CalendarCheck2}
                  value={<CountUp value={org.completed_events_count} />}
                  label={org.completed_events_count === 1 ? 'Event hosted' : 'Events hosted'}
                />
              ) : null}
              {followers > 0 ? (
                <TrustItem
                  icon={Users}
                  value={<CountUp value={followers} />}
                  label={followers === 1 ? 'Follower' : 'Followers'}
                />
              ) : null}
              {reviews.average !== null ? (
                <TrustItem
                  icon={Star}
                  iconClassName="fill-current text-warning"
                  value={<span className="tabular-nums">{reviews.average.toFixed(1)}</span>}
                  label={`${reviews.count} ${reviews.count === 1 ? 'review' : 'reviews'}${
                    reviews.verified_count > 0 ? ` · ${reviews.verified_count} verified` : ''
                  }`}
                />
              ) : null}
            </ul>
          </Entrance>
        </div>
      </section>
    </MotionProvider>
  );
}

function TrustItem({
  icon: Icon,
  value,
  label,
  iconClassName,
}: {
  icon: LucideIcon;
  value: React.ReactNode;
  label: string;
  iconClassName?: string;
}) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-border bg-surface/80 p-3 shadow-sm backdrop-blur sm:p-4">
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
        <Icon className={cn('size-5', iconClassName)} aria-hidden />
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="text-h4 font-bold text-foreground">{value}</span>
        <span className="truncate text-caption text-muted-foreground">{label}</span>
      </span>
    </li>
  );
}
