'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  MapPin,
  Ticket,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProgressBar } from '@/components/ui';
import { useAuth } from '@/lib/auth/auth-provider';
import { addDays, istToday } from '@/lib/discovery/calendar';
import { formatMoney } from '@/lib/discovery/format';
import { defaultFilter, type DashboardFilter } from '@/lib/organizer/dashboard-filter';
import {
  useEventRows,
  useOrganizerBookings,
  useOrganizerSummary,
  useSettlements,
} from '@/lib/organizer/queries';
import { owedTotal, useAttention, type AttentionItem } from '@/lib/organizer/attention';
import { ORGANIZER_SECTIONS } from '@/lib/organizer/nav';
import { cn } from '@/lib/utils/cn';
import type { EventRow, OrganizerBooking } from '@/lib/api/organizer';
import { EmptyState, ErrorState, Poster, Skeleton } from './primitives';
import { TrendLine } from './charts';
import { FilterBar, daysBetween } from './range-panel';
import { BookingBadge, StatusBadge } from './status-badge';

/**
 * The dashboard home, laid out as the supplied design:
 *
 *   header (greeting, filters, Create event)
 *   Total Revenue (+ chart)  |  four stat cards
 *   Event Performance        |  Action Centre
 *   Recent Bookings | Operational Overview | Financial Overview
 *   Business Insights
 *
 * ── EVERY FIGURE IS REAL, AND "VS LAST PERIOD" IS A REAL SECOND QUERY ─────
 *
 * The design shows "+18.5% vs last period". That is honest here because the
 * previous window (same length, ending the day before the filter starts) is
 * fetched from the same summary endpoint. When the previous window is zero
 * there is no baseline, so no percentage is drawn — never "+100%".
 *
 * What the design shows that nothing here backs, and so is absent: the
 * "event awaiting approval" row (events go straight to live), the support card
 * and the "Create your next event" promo tile (the sidebar and the header
 * button already do both), and a "Net earnings" that mixes bases — the
 * Financial card is one basis throughout (settlements, all time, for the
 * selected events).
 */
export function DashboardHome() {
  const today = React.useMemo(() => istToday(), []);
  const [filter, setFilter] = React.useState<DashboardFilter>(() =>
    defaultFilter(addDays(today, 0)),
  );
  // The design opens on 30 days.
  React.useEffect(() => {
    setFilter((f) => ({ ...f, from: addDays(today, -29) }));
  }, [today]);

  const days = daysBetween(filter.from, filter.to);
  const prevTo = addDays(filter.from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  const summary = useOrganizerSummary(filter.from, filter.to, filter.eventIds);
  const previous = useOrganizerSummary(prevFrom, prevTo, filter.eventIds);

  const rowsQuery = useEventRows({});
  React.useEffect(() => {
    if (rowsQuery.hasNextPage && !rowsQuery.isFetchingNextPage) void rowsQuery.fetchNextPage();
  }, [rowsQuery]);
  const allRows = React.useMemo(
    () => rowsQuery.data?.pages.flatMap((page) => page.data) ?? [],
    [rowsQuery.data],
  );
  const rows = React.useMemo(
    () =>
      filter.eventIds === null ? allRows : allRows.filter((e) => filter.eventIds!.includes(e.id)),
    [allRows, filter.eventIds],
  );

  return (
    <div className="flex flex-col gap-block-lg">
      <DashboardHeader filter={filter} onChange={setFilter} today={today} />

      <div className="grid gap-block xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <RevenueCard summary={summary} previous={previous} filter={filter} />
        <StatGrid
          summary={summary}
          previous={previous}
          rows={rows}
          loading={rowsQuery.isPending}
        />
      </div>

      <div className="grid gap-block xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <EventPerformance rows={rows} state={rowsQuery} />
        <ActionCentre />
      </div>

      <div className="grid gap-block xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <RecentBookings eventIds={filter.eventIds} />
        <OperationalOverview rows={rows} loading={rowsQuery.isPending} />
        <FinancialOverview eventIds={filter.eventIds} />
      </div>

      <BusinessInsights
        rows={rows}
        summary={summary.data}
        previous={previous.data}
      />

      <AllSections />
    </div>
  );
}

/* ───────────────────────────── shared bits ───────────────────────────── */

type Summary = ReturnType<typeof useOrganizerSummary>;

const CARD = 'rounded-xl border border-border bg-surface p-card shadow-sm lg:p-card-lg';

/** % change against a baseline, or null when there is none (never "+100%"). */
function pctChange(now: number | undefined, before: number | undefined): number | null {
  if (now === undefined || before === undefined || before <= 0) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

function Delta({ value, suffix = 'vs last period' }: { value: number | null; suffix?: string }) {
  if (value === null) {
    return <span className="text-caption text-muted-foreground">No earlier period to compare</span>;
  }
  const up = value >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-1 text-caption text-muted-foreground">
      <span
        className={cn(
          'inline-flex items-center gap-0.5 font-medium',
          up ? 'text-success' : 'text-warning',
        )}
      >
        <Icon className="size-3.5" aria-hidden />
        {up ? '+' : ''}
        {value}%
      </span>
      {suffix}
    </span>
  );
}

function DashboardHeader({
  filter,
  onChange,
  today,
}: {
  filter: DashboardFilter;
  onChange: (f: DashboardFilter) => void;
  today: string;
}) {
  const { user } = useAuth();
  const first = (user as { first_name?: string; name?: string } | null)?.first_name
    ?? (user as { name?: string } | null)?.name?.split(' ')[0];
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-label text-primary">Curatix Organizer</p>
          <h1 className="text-h3 font-semibold text-foreground">
            {first ? `Welcome back, ${first}` : 'Welcome back'}
          </h1>
          <p className="text-body-sm text-muted-foreground">
            Here is what is happening with your events.
          </p>
        </div>
        <Button asChild size="md">
          <Link href="/dashboard/events/new">
            <CalendarPlus className="size-4 shrink-0" aria-hidden />
            Create event
          </Link>
        </Button>
      </div>
      <FilterBar filter={filter} onChange={onChange} today={today} />
    </header>
  );
}

function CardTitle({
  icon: Icon,
  title,
  href,
  linkLabel,
  badge,
}: {
  icon: LucideIcon;
  title: string;
  href?: string;
  linkLabel?: string;
  badge?: number;
}) {
  return (
    <header className="flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-body font-semibold text-foreground">
        <Icon className="size-5 text-primary" aria-hidden />
        {title}
        {badge ? (
          <span className="rounded-full bg-destructive px-1.5 text-caption font-medium text-destructive-foreground">
            {badge}
          </span>
        ) : null}
      </h2>
      {href ? (
        <Link
          href={href}
          className="group inline-flex shrink-0 items-center gap-1 rounded-full text-label text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {linkLabel ?? 'View all'}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      ) : null}
    </header>
  );
}

/* ───────────────────────────── revenue + stats ───────────────────────── */

function RevenueCard({
  summary,
  previous,
  filter,
}: {
  summary: Summary;
  previous: Summary;
  filter: DashboardFilter;
}) {
  const totals = summary.data?.totals;
  const delta = pctChange(totals?.revenue_minor, previous.data?.totals.revenue_minor);
  return (
    <section className={cn(CARD, 'flex flex-col gap-3')} aria-label="Total revenue">
      <h2 className="flex items-center gap-2 text-body font-semibold text-foreground">
        Total Revenue
      </h2>
      {summary.isError ? (
        <ErrorState message="Could not load revenue." onRetry={() => void summary.refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-h2 font-bold tabular-nums text-foreground">
              {totals ? formatMoney(totals.revenue_minor) : <Skeleton className="h-9 w-40" />}
            </span>
            {delta !== null ? <Delta value={delta} suffix="" /> : null}
          </div>
          <p className="text-caption text-muted-foreground">
            {previous.data
              ? `vs ${formatMoney(previous.data.totals.revenue_minor)} last period`
              : `${summary.data?.days ?? ''} days`}
          </p>
          {summary.isPending ? (
            <Skeleton className="h-44 w-full" />
          ) : (
            <TrendLine
              points={summary.data?.series.revenue ?? []}
              label={`Revenue, ${filter.from} to ${filter.to}`}
              format={formatMoney}
            />
          )}
        </>
      )}
    </section>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  foot,
}: {
  icon: LucideIcon;
  label: string;
  value: string | null;
  foot: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-card shadow-sm">
      <p className="flex items-center gap-2 text-label font-medium text-foreground">
        <Icon className="size-4 text-primary" aria-hidden />
        {label}
      </p>
      <p className="text-h3 font-bold tabular-nums leading-tight text-foreground">
        {value ?? <Skeleton className="h-8 w-20" />}
      </p>
      {foot}
    </div>
  );
}

function StatGrid({
  summary,
  previous,
  rows,
  loading,
}: {
  summary: Summary;
  previous: Summary;
  rows: EventRow[];
  loading: boolean;
}) {
  const t = summary.data?.totals;
  const p = previous.data?.totals;
  const active = rows.filter((e) => e.status === 'live');
  const upcoming = active.filter((e) => Date.parse(e.starts_at) > Date.now()).length;
  const checkins = rows.reduce((sum, e) => sum + e.checkins, 0);
  const sold = rows.reduce((sum, e) => sum + e.sold, 0);
  return (
    <div className="grid grid-cols-2 gap-3 self-start">
      <StatCard
        icon={Ticket}
        label="Tickets Sold"
        value={t ? String(t.tickets) : null}
        foot={<Delta value={pctChange(t?.tickets, p?.tickets)} />}
      />
      <StatCard
        icon={CalendarDays}
        label="Active Events"
        value={loading ? null : String(active.length)}
        foot={<span className="text-caption text-muted-foreground">{upcoming} upcoming</span>}
      />
      <StatCard
        icon={Users}
        label="Total Bookings"
        value={t ? String(t.bookings_confirmed) : null}
        foot={<Delta value={pctChange(t?.bookings_confirmed, p?.bookings_confirmed)} />}
      />
      <StatCard
        icon={CheckCircle2}
        label="Check-ins"
        value={loading ? null : String(checkins)}
        foot={
          <span className="text-caption text-muted-foreground">
            {sold > 0 ? `${Math.round((checkins / sold) * 100)}% attendance` : 'No tickets issued'}
          </span>
        }
      />
    </div>
  );
}

/* ───────────────────────────── event performance ─────────────────────── */

function EventPerformance({
  rows,
  state,
}: {
  rows: EventRow[];
  state: { isPending: boolean; isError: boolean; refetch: () => unknown };
}) {
  // Live first (soonest), then drafts; three cards, like the design.
  const order = (e: EventRow) => (e.status === 'live' ? 0 : e.status === 'draft' ? 2 : 1);
  const cards = rows
    .filter((e) => e.status !== 'archived')
    .slice()
    .sort((a, b) => order(a) - order(b) || Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 3);
  return (
    <section className={cn(CARD, 'flex flex-col gap-3')}>
      <CardTitle icon={Trophy} title="Event Performance" href="/dashboard/events" linkLabel="View all events" />
      {state.isError ? (
        <ErrorState message="Could not load your events." onRetry={() => void state.refetch()} />
      ) : state.isPending ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="hidden h-56 w-full rounded-xl sm:block" />
          <Skeleton className="hidden h-56 w-full rounded-xl sm:block" />
        </div>
      ) : cards.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No events yet"
          body="Create your first event and its sales show up here."
          action={
            <Button asChild size="md">
              <Link href="/dashboard/events/new">Create an event</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-3">
          {cards.map((event) => (
            <li key={event.id}>
              <PerformanceCard event={event} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PerformanceCard({ event }: { event: EventRow }) {
  const sell = event.capacity > 0 ? event.sold / event.capacity : null;
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface">
      <div className="relative aspect-[16/9] bg-muted">
        <Poster url={event.poster_url} className="size-full object-cover" />
        <span className="absolute left-2 top-2">
          <StatusBadge status={event.status} capacity={event.capacity} sold={event.sold} />
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <h3 className="line-clamp-1 text-body-sm font-semibold text-foreground">{event.title}</h3>
        <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
          <CalendarDays className="size-3.5 shrink-0" aria-hidden />
          <time dateTime={event.starts_at}>
            {new Date(event.starts_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
          </time>
          {event.city ? ` · ${event.city}` : ''}
        </p>
        <p className="flex items-center gap-1.5 text-caption text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate">{event.venue || 'Venue to be announced'}</span>
        </p>
        {sell === null ? (
          <p className="text-caption text-muted-foreground">No ticket types yet</p>
        ) : (
          <>
            <p className="text-caption tabular-nums text-foreground">
              <span className="font-semibold">{Math.round(sell * 100)}% sold</span>{' '}
              <span className="text-muted-foreground">
                ({event.sold} / {event.capacity})
              </span>
            </p>
            <ProgressBar value={sell} aria-label={`${event.sold} of ${event.capacity} tickets sold`} />
          </>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <span className="text-body-sm font-semibold tabular-nums">{formatMoney(event.revenue_minor)}</span>
          <Button asChild size="sm" variant="outline">
            <Link href={`/dashboard/events?event=${event.id}`}>Manage</Link>
          </Button>
        </div>
      </div>
    </article>
  );
}

/* ───────────────────────────── action centre ─────────────────────────── */

const DOT: Record<AttentionItem['severity'], string> = {
  critical: 'bg-destructive',
  warning: 'bg-warning',
  info: 'bg-info',
};

function ActionCentre() {
  const attention = useAttention();
  const items = attention.items.slice(0, 4);
  return (
    <section className={cn(CARD, 'flex flex-col gap-3')}>
      <CardTitle
        icon={Bell}
        title="Action Centre"
        badge={attention.items.length}
        href="/dashboard/activity"
        linkLabel="View all"
      />
      {attention.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length === 0 ? (
        <p className="py-6 text-center text-body-sm text-muted-foreground">
          Nothing needs your attention right now.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-3 py-3">
              <span className={cn('size-2.5 shrink-0 rounded-full', DOT[item.severity])} aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body-sm font-medium text-foreground">{item.title}</span>
                <span className="line-clamp-1 text-caption text-muted-foreground">{item.detail}</span>
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href={item.href}>{item.action}</Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ───────────────────────────── recent bookings ───────────────────────── */

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function RecentBookings({ eventIds }: { eventIds: string[] | null }) {
  const query = useOrganizerBookings({});
  const rows = (query.data?.pages.flatMap((page) => page.data) ?? [])
    .filter((b: OrganizerBooking) => eventIds === null || eventIds.includes(b.event_id))
    .slice(0, 5);
  return (
    <section className={cn(CARD, 'flex min-w-0 flex-col gap-3')}>
      <CardTitle icon={Ticket} title="Recent Bookings" href="/dashboard/bookings" linkLabel="View all bookings" />
      {query.isError ? (
        <ErrorState message="Could not load bookings." onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-body-sm text-muted-foreground">No bookings yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-caption">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1.5 pr-2 font-medium">Booking ID</th>
                <th className="py-1.5 pr-2 font-medium">Customer</th>
                <th className="py-1.5 pr-2 font-medium">Event</th>
                <th className="py-1.5 pr-2 text-right font-medium">Qty</th>
                <th className="py-1.5 pr-2 text-right font-medium">Amount</th>
                <th className="py-1.5 pr-2 font-medium">Status</th>
                <th className="py-1.5 font-medium">Time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id} className="border-t border-border">
                  <td className="py-2 pr-2 font-mono uppercase">#{b.id.slice(0, 6)}</td>
                  <td className="max-w-[8rem] truncate py-2 pr-2">{b.customer_name || b.customer_email}</td>
                  <td className="max-w-[9rem] truncate py-2 pr-2">{b.event_title}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">{b.quantity}</td>
                  <td className="py-2 pr-2 text-right tabular-nums">
                    {b.total_amount_minor === null ? '—' : formatMoney(b.total_amount_minor)}
                  </td>
                  <td className="py-2 pr-2"><BookingBadge status={b.status} /></td>
                  <td className="whitespace-nowrap py-2 text-muted-foreground">{ago(b.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ───────────────────────────── operations + finance ──────────────────── */

function OperationalOverview({ rows, loading }: { rows: EventRow[]; loading: boolean }) {
  const sold = rows.reduce((sum, e) => sum + e.sold, 0);
  const checked = rows.reduce((sum, e) => sum + e.checkins, 0);
  const rate = sold > 0 ? checked / sold : null;
  const R = 42;
  const C = 2 * Math.PI * R;
  return (
    <section className={cn(CARD, 'flex flex-col gap-3')}>
      <CardTitle icon={CheckCircle2} title="Operational Overview" href="/dashboard/check-in" linkLabel="Open check-in" />
      {loading ? (
        <Skeleton className="h-36 w-full" />
      ) : (
        <div className="flex items-center gap-4">
          <div className="relative size-28 shrink-0">
            <svg viewBox="0 0 100 100" className="size-full -rotate-90" role="img"
              aria-label={rate === null ? 'No attendance yet' : `${Math.round(rate * 100)} percent attendance`}>
              <circle cx="50" cy="50" r={R} fill="none" strokeWidth="9" className="stroke-muted" />
              <circle cx="50" cy="50" r={R} fill="none" strokeWidth="9" strokeLinecap="round"
                className="stroke-primary" strokeDasharray={C}
                strokeDashoffset={C * (1 - (rate ?? 0))} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-h4 font-bold tabular-nums">{rate === null ? '—' : `${Math.round(rate * 100)}%`}</span>
              <span className="text-caption text-muted-foreground">Attendance</span>
            </div>
          </div>
          <dl className="flex flex-col gap-2 text-caption">
            <div><dt className="text-muted-foreground">Checked in</dt><dd className="text-body font-semibold tabular-nums">{checked}</dd></div>
            <div><dt className="text-muted-foreground">Total attendees</dt><dd className="text-body font-semibold tabular-nums">{sold}</dd></div>
            <div><dt className="text-muted-foreground">Remaining</dt><dd className="text-body font-semibold tabular-nums">{Math.max(sold - checked, 0)}</dd></div>
          </dl>
        </div>
      )}
    </section>
  );
}

function FinancialOverview({ eventIds }: { eventIds: string[] | null }) {
  const query = useSettlements();
  const all = query.data?.pages.flatMap((page) => page.data) ?? [];
  const rows = all.filter((r) => eventIds === null || eventIds.includes(r.event_id));
  const sum = (pick: (r: (typeof rows)[number]) => number) => rows.reduce((t, r) => t + pick(r), 0);
  const cells: { label: string; value: number }[] = [
    { label: 'Gross revenue', value: sum((r) => r.gross) },
    { label: 'Platform fees', value: sum((r) => r.platform_fee) },
    { label: 'Refunds', value: sum((r) => r.refunds) },
    { label: 'Net earnings', value: sum((r) => r.net) },
    { label: 'Paid out', value: sum((r) => (r.status === 'paid' ? r.net : 0)) },
    { label: 'Awaiting payout', value: owedTotal(rows) },
  ];
  return (
    <section className={cn(CARD, 'flex flex-col gap-3')}>
      <CardTitle icon={Wallet} title="Financial Overview" href="/dashboard/payouts" linkLabel="View details" />
      {query.isError ? (
        <ErrorState message="Could not load payouts." onRetry={() => void query.refetch()} />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 xl:grid-cols-2">
            {cells.map((c) => (
              <div key={c.label}>
                <dt className="text-caption text-muted-foreground">{c.label}</dt>
                <dd className="text-body font-semibold tabular-nums">
                  {query.isPending ? <Skeleton className="h-5 w-20" /> : formatMoney(c.value)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-caption text-muted-foreground">All time, for the events selected above.</p>
        </>
      )}
    </section>
  );
}

/* ───────────────────────────── business insights ─────────────────────── */

function BusinessInsights({
  rows,
  summary,
  previous,
}: {
  rows: EventRow[];
  summary: ReturnType<typeof useOrganizerSummary>['data'];
  previous: ReturnType<typeof useOrganizerSummary>['data'];
}) {
  const top = rows.slice().sort((a, b) => b.revenue_minor - a.revenue_minor)[0];
  const revenue = pctChange(summary?.totals.revenue_minor, previous?.totals.revenue_minor);
  const tickets = pctChange(summary?.totals.tickets, previous?.totals.tickets);
  return (
    <section className={cn(CARD, 'flex flex-col gap-3')}>
      <h2 className="text-body font-semibold text-foreground">Business Insights</h2>
      <dl className="grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-caption text-muted-foreground">Top performing event</dt>
          <dd className="text-body font-semibold">{top && top.revenue_minor > 0 ? top.title : '—'}</dd>
          {top && top.revenue_minor > 0 ? (
            <dd className="text-caption text-muted-foreground">{formatMoney(top.revenue_minor)} revenue</dd>
          ) : null}
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">Revenue growth</dt>
          <dd><Delta value={revenue} suffix="vs previous period" /></dd>
        </div>
        <div>
          <dt className="text-caption text-muted-foreground">Ticket sales trend</dt>
          <dd><Delta value={tickets} suffix="vs last period" /></dd>
        </div>
      </dl>
      {revenue !== null ? (
        <p className="rounded-lg bg-primary-subtle p-stack text-body-sm text-foreground">
          {revenue >= 0
            ? `Your events are performing well. Revenue is up ${revenue}% compared with the previous period.`
            : `Revenue is down ${Math.abs(revenue)}% compared with the previous period.`}
        </p>
      ) : null}
    </section>
  );
}

/**
 * EVERY SECTION, ON THE LANDING PAGE — and it is here because the drawer left.
 *
 * The organizer has thirteen destinations and the footer bar has five. Removing
 * the hamburger without this would strand seven of them on a phone: bookings,
 * crew, customers, promotions, refunds, reviews and support would exist, be
 * routable, and be reachable from nothing. That is a worse outcome than the
 * drawer, not a cleaner one.
 *
 * So the landing page carries the rest. It is `lg:hidden` because above that
 * width the sidebar is still the navigation and a second copy of it on the home
 * page would be clutter — the exact thing this redesign is removing.
 *
 * Driven by `ORGANIZER_SECTIONS`, the same list the sidebar and the ⌘K palette
 * read, so a section added later appears here without anybody remembering to.
 * The five already on the footer bar are filtered out rather than repeated.
 */
/**
 * ANALYTICS IS NOT ON THE BAR ANY MORE, AND THIS SET IS WHY THAT IS SAFE.
 *
 * The bar's fifth tab used to be `/dashboard/analytics`; it is `/dashboard`
 * now, because Home was moved to the public landing page and something had to
 * keep the organizer's own landing — and this grid with it — reachable. Taking
 * analytics off the bar without taking it OUT of this set would have left it
 * in neither place: routable, and linked from nothing on a phone.
 */
const ON_THE_FOOTER_BAR = new Set([
  '/dashboard',
  '/dashboard/events',
  '/dashboard/events/new',
  '/dashboard/check-in',
]);

function AllSections() {
  const rest = ORGANIZER_SECTIONS.filter((section) => !ON_THE_FOOTER_BAR.has(section.href));
  if (rest.length === 0) return null;

  return (
    <section className="flex flex-col gap-stack lg:hidden">
      <SectionHeading title="Everything else" />
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {rest.map((section) => {
          const Icon = section.icon;
          return (
            <li key={section.href}>
              <Link
                href={section.href}
                className={cn(
                  'flex min-h-control flex-col gap-1.5 rounded-2xl border border-border bg-surface p-card shadow-sm',
                  'transition-colors duration-fast hover:border-primary/30 hover:bg-muted/50',
                  'motion-reduce:transition-none',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
              >
                <Icon className="size-5 text-primary" aria-hidden />
                <span className="text-body-sm font-medium text-foreground">{section.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SectionHeading({
  title,
  hint,
  href,
  linkLabel,
}: {
  title: string;
  hint?: string;
  href?: string;
  linkLabel?: string;
}) {
  return (
    <header className="flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h2 className="text-body font-semibold text-foreground">{title}</h2>
        {hint ? <p className="text-caption text-muted-foreground">{hint}</p> : null}
      </div>
      {href ? (
        // Violet survives here as a LINK accent — text, never a fill. The one
        // filled control on this screen is in the top bar.
        <Link
          href={href}
          className="group inline-flex shrink-0 items-center gap-1 rounded-full text-label text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {linkLabel ?? 'View all'}
          <ArrowRight
            className="size-3.5 transition-transform duration-fast group-hover:translate-x-0.5 motion-reduce:transition-none"
            aria-hidden
          />
        </Link>
      ) : null}
    </header>
  );
}
