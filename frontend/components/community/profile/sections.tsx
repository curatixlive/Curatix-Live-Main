import * as React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Facebook, Globe, Instagram, Twitter, Youtube, type LucideIcon } from 'lucide-react';
import { AvailabilityBadge } from '@/components/discovery/availability-badge';
import { PosterCard } from '@/components/discovery/poster-card';
import { EventPosterArt } from '@/components/illustrations/poster';
import type { Community } from '@/lib/api/community';
import type { EventCard } from '@/lib/api/types';
import { availabilityBadge } from '@/lib/discovery/availability';
import { categoryBySlug, inferCategory } from '@/lib/discovery/categories';
import { formatEventDate, formatEventDateLong, formatFromPrice } from '@/lib/discovery/format';
import { eventPath } from '@/lib/events/ref';
import { MotionProvider, Reveal, RevealItem } from '@/lib/motion';
import { cn } from '@/lib/utils/cn';
import { categoryTint } from '@/components/discovery/category-tint';
import { RatingBar, RatingStars } from './rating-stars';
import { ReviewActions } from './review-actions';

/**
 * Section layouts for the organiser profile. Each answers a different
 * question, so each has its own shape rather than being one card repeated:
 *
 *   Upcoming  → one hero-sized feature card, then a poster grid
 *   Past      → a horizontal "history" strip of covers, newest first
 *   Reviews   → a rating hero, distribution bars and pulled quotes
 *   About     → editorial text beside a facts panel
 *
 * Every section is ABSENT, not empty, when nothing backs it.
 */

export const FRAME = 'mx-auto flex w-full max-w-6xl flex-col gap-12 px-4 sm:gap-16 sm:px-6';

export function ProfileSection({
  id,
  title,
  kicker,
  action,
  children,
}: {
  id: string;
  title: string;
  kicker?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          {kicker ? (
            <p className="text-caption font-semibold uppercase tracking-wider text-primary">
              {kicker}
            </p>
          ) : null}
          <h2 id={`${id}-h`} className="text-h3 font-bold tracking-tight">
            {title}
          </h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Cover({
  event,
  sizes,
  priority,
}: {
  event: EventCard;
  sizes: string;
  priority?: boolean;
}) {
  const category = categoryBySlug(event.category) ?? inferCategory(event);
  const tint = categoryTint(category?.slug);
  return event.poster_url ? (
    <Image
      src={event.poster_url}
      alt=""
      fill
      sizes={sizes}
      priority={priority}
      className="object-cover"
    />
  ) : (
    <EventPosterArt slug={category?.slug ?? ''} seed={event.id} className={tint.surface} />
  );
}

/** The next event, big. Everything else comes after it. */
function FeatureEvent({ event }: { event: EventCard }) {
  const badge = availabilityBadge(event);
  const price = formatFromPrice(event.from_price);
  return (
    <article
      data-event-poster={event.id}
      className="group relative isolate overflow-hidden rounded-3xl bg-ink-950 shadow-lg"
    >
      <div className="relative aspect-[4/5] w-full sm:aspect-[16/9] lg:aspect-[21/9]">
        <Cover event={event} sizes="(min-width: 1152px) 1152px, 100vw" priority />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
        />
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5 text-white sm:p-8">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-white/15 px-3 py-1 text-caption font-semibold backdrop-blur">
              Next up · {formatEventDate(event.starts_at)}
            </span>
            {badge ? <AvailabilityBadge badge={badge} /> : null}
          </div>
          <h3 className="max-w-3xl text-h3 font-bold leading-tight sm:text-h2">
            <Link
              href={eventPath(event)}
              className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {event.title}
            </Link>
          </h3>
          <p className="text-body-sm text-white/80">
            {formatEventDateLong(event.starts_at)} · {event.venue}
            {event.city ? `, ${event.city}` : ''}
            {price ? ` · ${price}` : ''}
          </p>
        </div>
      </div>
    </article>
  );
}

export function UpcomingSection({
  events,
  title = 'Upcoming events',
}: {
  events: EventCard[];
  title?: string;
}) {
  if (!events.length) return null;
  const [first, ...rest] = events;
  return (
    <ProfileSection id="upcoming" title={title} kicker="On sale now">
      <Reveal className="flex flex-col gap-6">
        <RevealItem>
          <FeatureEvent event={first!} />
        </RevealItem>
        {rest.length ? (
          <RevealItem>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
              {rest.map((event, i) => (
                <li key={event.id}>
                  <PosterCard event={event} allEvents={events} index={i + 1} />
                </li>
              ))}
            </ul>
          </RevealItem>
        ) : null}
      </Reveal>
    </ProfileSection>
  );
}

/** Past events as a visual history: a snap strip of covers with their month. */
export function PastSection({
  events,
  title = 'Event history',
}: {
  events: EventCard[];
  title?: string;
}) {
  if (!events.length) return null;
  return (
    <ProfileSection id="past" title={title} kicker="Previously">
      <Reveal
        as="ul"
        className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:mx-0 sm:px-0"
      >
        {events.map((event) => {
          const when = new Date(event.starts_at);
          return (
            <RevealItem as="li" key={event.id} className="w-44 shrink-0 snap-start sm:w-52">
              <Link
                href={eventPath(event)}
                className="group flex flex-col gap-2 focus-visible:outline-none"
              >
                <span className="text-caption font-semibold uppercase tracking-wider text-muted-foreground">
                  {when.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                </span>
                <span className="relative aspect-[4/5] w-full overflow-hidden rounded-2xl bg-muted ring-offset-2 ring-offset-background group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <span className="absolute inset-0 transition-transform duration-slow group-hover:scale-105 motion-reduce:transition-none">
                    <Cover event={event} sizes="208px" />
                  </span>
                </span>
                <span className="line-clamp-2 text-body-sm font-semibold leading-snug">
                  {event.title}
                </span>
                <span className="truncate text-caption text-muted-foreground">{event.venue}</span>
              </Link>
            </RevealItem>
          );
        })}
      </Reveal>
    </ProfileSection>
  );
}

export function HighlightsSection({ highlights }: { highlights: Community['highlights'] }) {
  if (!highlights.length) return null;
  return (
    <ProfileSection id="highlights" title="Photos from past events" kicker="Highlights">
      <Reveal as="ul" className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        {highlights.slice(0, 7).map((image, i) => (
          <RevealItem
            as="li"
            key={image.id}
            className={cn(
              'relative overflow-hidden rounded-2xl bg-muted',
              i === 0 ? 'col-span-2 row-span-2 aspect-square' : 'aspect-square',
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- remote organiser media */}
            <img
              src={image.url}
              alt={image.alt}
              loading="lazy"
              className="size-full object-cover transition-transform duration-slow hover:scale-105 motion-reduce:transition-none"
            />
          </RevealItem>
        ))}
      </Reveal>
    </ProfileSection>
  );
}

export function ReviewsSection({
  reviews,
  limit,
  moreHref,
  organizationId,
}: {
  reviews: Community['reviews'];
  /** Enables the organiser's reply/report controls (shown only to managers). */
  organizationId?: string;
  limit?: number;
  moreHref?: string;
}) {
  if (reviews.average === null || reviews.count === 0) return null;
  const shown = reviews.latest.slice(0, limit ?? reviews.latest.length);
  return (
    <ProfileSection
      id="reviews"
      title="What attendees say"
      kicker="Reviews"
      action={
        moreHref && reviews.count > shown.length ? (
          <Link href={moreHref} className="text-body-sm font-semibold text-primary hover:underline">
            See all {reviews.count}
          </Link>
        ) : null
      }
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_1fr] lg:gap-10">
        <div className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex items-end gap-3">
            <span className="text-h1 font-bold tabular-nums leading-none sm:text-display">
              {reviews.average.toFixed(1)}
            </span>
            <span className="pb-1 text-body-sm text-muted-foreground">out of 5</span>
          </div>
          <RatingStars value={reviews.average} />
          <p className="text-body-sm text-muted-foreground">
            {reviews.count} {reviews.count === 1 ? 'review' : 'reviews'}
            {reviews.verified_count > 0
              ? ` · ${reviews.verified_count} from verified attendees`
              : ''}
          </p>
          <ul className="flex flex-col gap-1.5" aria-label="Rating breakdown">
            {[5, 4, 3, 2, 1].map((stars) => {
              const count = reviews.distribution[String(stars)] ?? 0;
              const pct = Math.round((count / reviews.count) * 100);
              return (
                <li
                  key={stars}
                  className="flex items-center gap-2 text-caption text-muted-foreground"
                >
                  <span className="w-3 tabular-nums">{stars}</span>
                  <RatingBar pct={pct} />
                  <span className="w-8 text-right tabular-nums">{count}</span>
                </li>
              );
            })}
          </ul>
        </div>
        <Reveal as="ul" className="grid gap-4 md:grid-cols-2">
          {shown.map((review) => (
            <RevealItem
              as="li"
              key={review.id}
              className="flex flex-col gap-3 rounded-3xl border border-border bg-surface p-5"
            >
              <RatingStars value={review.rating} size="size-4" />
              {review.body ? (
                <p className="line-clamp-5 text-body leading-relaxed">“{review.body}”</p>
              ) : null}
              <p className="mt-auto text-caption text-muted-foreground">
                <span className="font-semibold text-foreground">{review.reviewer}</span>
                {' · '}
                {review.verified_attendee ? 'Verified attendee' : 'Ticket holder'}
                {' · '}
                <Link href={eventPath({ id: review.event_id })} className="underline">
                  {review.event_title}
                </Link>
              </p>
              {review.response ? (
                <div className="rounded-2xl bg-muted/60 p-4">
                  <p className="text-caption font-semibold uppercase tracking-wider text-primary">
                    Response from the organiser
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words text-body-sm leading-relaxed">
                    {review.response.body}
                  </p>
                </div>
              ) : null}
              {organizationId ? (
                <ReviewActions
                  organizationId={organizationId}
                  reviewId={review.id}
                  initialResponse={review.response?.body ?? null}
                />
              ) : null}
            </RevealItem>
          ))}
        </Reveal>
      </div>
    </ProfileSection>
  );
}

type Link_ = { href: string; label: string; Icon: LucideIcon };

export function profileLinks(org: Community['organization']): Link_[] {
  return (
    [
      { href: org.website, label: 'Website', Icon: Globe },
      { href: org.facebook, label: 'Facebook', Icon: Facebook },
      { href: org.socials.instagram, label: 'Instagram', Icon: Instagram },
      { href: org.socials.youtube, label: 'YouTube', Icon: Youtube },
      { href: org.socials.x, label: 'X', Icon: Twitter },
    ] as Link_[]
  ).filter((l) => Boolean(l.href));
}

/** Editorial intro: the bio in large type, with the facts and links beside it. */
export function IntroSection({
  org,
  full = false,
}: {
  org: Community['organization'];
  full?: boolean;
}) {
  const links = profileLinks(org);
  if (!org.bio && !links.length && !org.established_year) return null;
  return (
    <ProfileSection id="about" title={`About ${org.name}`} kicker="Who we are">
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem] lg:gap-12">
        {org.bio ? (
          <p
            className={cn(
              'whitespace-pre-line text-body-lg leading-relaxed text-foreground/90',
              !full && 'line-clamp-6',
            )}
          >
            {org.bio}
          </p>
        ) : (
          <span />
        )}
        <div className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-5">
          {org.established_year ? (
            <p className="text-body-sm text-muted-foreground">
              Established{' '}
              <span className="font-semibold text-foreground">{org.established_year}</span>
            </p>
          ) : null}
          {links.length ? (
            <ul className="flex flex-wrap gap-2">
              {links.map(({ href, label, Icon }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-2 text-body-sm font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Icon className="size-4" aria-hidden />
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </ProfileSection>
  );
}

/** Wraps a tab body: the shared frame and the motion provider the sections need. */
export function ProfileBody({ children }: { children: React.ReactNode }) {
  return (
    <MotionProvider>
      <div className={cn(FRAME, 'py-10 sm:py-14')}>{children}</div>
    </MotionProvider>
  );
}

export function EmptyProfile({ name }: { name: string }) {
  return (
    <p className="rounded-3xl border border-dashed border-border p-8 text-center text-body text-muted-foreground">
      {name} has not published anything yet. Follow them to hear what is next.
    </p>
  );
}
