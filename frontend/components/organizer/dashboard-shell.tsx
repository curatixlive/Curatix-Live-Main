'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCoHostedEvents } from '@/lib/api/event-access-admin';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ChevronDown, Loader2, LogOut, Menu, Search, Ticket } from 'lucide-react';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth/auth-provider';
import { useScope } from '@/lib/identity/scope';
import { organizerPageTitle } from '@/lib/organizer/nav';
import { useSidebar } from '@/lib/organizer/use-sidebar';
import {
  OrganizerFooterNav,
  ORGANIZER_NAV_CLEARANCE,
} from '@/components/organizer/organizer-footer-nav';
import { BrandLockup, BrandMark } from '@/components/shell/brand-mark';
import { SceneWelcome } from '@/components/illustrations/onboarding-scenes';
import { SpotListing } from '@/components/illustrations/spots';
import { cn } from '@/lib/utils/cn';
import { NotificationBell } from './notification-bell';
import { OrganizerPalette } from './command-palette';
import { LeaveDashboardGuard } from './leave-dashboard-guard';
import { MobileMenu } from './mobile-menu';
import { SidebarNav } from './sidebar-nav';

/**
 * The organizer dashboard's frame: sidebar, top bar, and the guard around both.
 *
 * SAME TOKENS AS THE REST OF THE PLATFORM. An organizer console with its own
 * palette is a second product to maintain, and these are the people most
 * likely to move between the attendee site and here in one session. So the
 * near-black `--cta` pill, the warm `--nav-active` "you are here" fill and the
 * violet `--primary` accent mean exactly what they mean on the attendee site.
 *
 * ── THIS IS A WORKING SCREEN, NOT A LANDING PAGE ──────────────────────────
 *
 * DENSITY IS THE POINT. Sidebar rows are 36px on a desktop, the top bar is
 * 56px, content padding is one `--space-card` rung. The brief asked for
 * information density over decoration, and the way you get it is by not
 * spending 96px of vertical space on a heading that says "Dashboard" above a
 * breadcrumb that already said so.
 *
 * DENSITY IS NOT AN EXCUSE FOR A 32px TAP TARGET, though. Every control here
 * is `h-control` (44px) on a phone and only condenses to `h-control-sm` at
 * `lg`, where the pointer is a mouse — the drawer is thumb-operated at the
 * gate, and a check-in queue is the worst possible place to miss a button.
 *
 * ── ONE FILLED ACTION IN THE BAR ──────────────────────────────────────────
 *
 * "Create event" is the near-black `--cta` pill and it is the ONLY filled
 * control in the chrome. Search is an outline pill, the drawer/collapse/theme
 * controls are ghosts, the avatar is a quiet neutral medallion. A toolbar with
 * three filled buttons has no primary action, it has three equal ones.
 *
 * THE GUARD IS UX, NOT SECURITY. Every `/organizer/*` endpoint scopes its rows
 * to the caller server-side, and a signed-out request gets a 401 regardless.
 * This only decides what to render while the browser waits, and spares a
 * signed-out visitor a screenful of failing widgets.
 */
/**
 * Routes that lay themselves out (and so must not get the shell's own gutter and
 * max width). None today: the only one was `/dashboard/home`, the attendee
 * landing page, which no longer exists inside the organiser portal.
 */
const FULL_BLEED_ROUTES = new Set<string>();

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? '/dashboard';
  const { status } = useAuth();
  const { isOrganizer, hasOrganization, ready: scopeReady } = useScope();
  // Somebody who is not an approved organiser may still be a CO-HOST of an event
  // — the host let them in, so they get the dashboard (the server scopes every
  // read to what they were given). Asked only when they would otherwise be turned
  // away, so approved organisers pay nothing for it.
  const coHosted = useQuery({
    queryKey: ['organizer', 'cohosted-events'],
    queryFn: fetchCoHostedEvents,
    enabled: status === 'authenticated' && scopeReady && !isOrganizer,
    staleTime: 60_000,
  });
  const isCoHost = (coHosted.data ?? []).length > 0;
  const coHostResolved = isOrganizer || !coHosted.isPending;
  const { collapsed, ready, toggle } = useSidebar();
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  // A drawer that stays open over the page you just asked for is the most
  // common mobile dashboard annoyance.

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (
    status === 'unknown' ||
    (status === 'authenticated' && (!scopeReady || (!isOrganizer && !coHostResolved)))
  ) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <p className="inline-flex items-center gap-2 text-body-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Checking your access…
        </p>
      </div>
    );
  }

  if (status === 'anonymous') return <SignedOut />;

  // THE APPROVAL GATE.
  //
  // Being signed in was previously enough to open this shell, so anyone with
  // an account could reach the organizer dashboard — and anyone who had merely
  // typed an organization name got the full navigation. Every write behind it
  // is enforced server-side, so nothing could be DONE, but the product offered
  // a room full of doors that answer 403.
  //
  // `ready` matters: the organization list resolves after auth, and treating
  // "not loaded yet" as "not approved" would flash this panel at every real
  // organizer on every page load.
  if (scopeReady && !isOrganizer && !isCoHost) {
    return <AwaitingApproval hasOrganization={hasOrganization} />;
  }

  // The dashboard's own chrome is right for tables and forms and wrong for a
  // page that is itself a layout. One route qualifies today; the set is named
  // rather than inlined so the next one is a line here instead of a condition
  // grown inside the JSX.
  const bleed = FULL_BLEED_ROUTES.has(pathname);

  return (
    <div className="flex min-h-dvh bg-background">
      <Sidebar collapsed={collapsed} ready={ready} pathname={pathname} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* No props: the bar is the brand, the bell and the account menu. The
            palette is still opened by ⌘K, which the shell listens for above. */}
        <TopBar onOpenSearch={() => setPaletteOpen(true)} onToggleSidebar={toggle} />
        {/* Capped at 1600px and centred — a table stretched across an
            ultrawide is unreadable, not impressive.

            ── EXCEPT WHERE THE PAGE BRINGS ITS OWN WIDTH ──────────────────
            The landing page is built from `Section`/`Container`, which set
            their own gutter and their own max width. Nesting it inside this
            one gives it two of each: a hero that should be full-bleed sits
            inset by 24px inside a 1600px column inside the viewport, and every
            rail below it is gutter-on-gutter. Those routes get a bare `main`
            and lay themselves out. */}
        <main
          id="organizer-main"
          className={cn(
            'min-w-0 flex-1',
            bleed ? null : 'p-card lg:p-card-lg',
            ORGANIZER_NAV_CLEARANCE,
          )}
        >
          {bleed ? children : <div className="mx-auto w-full max-w-dashboard">{children}</div>}
        </main>
      </div>

      <OrganizerFooterNav />

      {/* Asks before any link hands the organizer to the attendee shell. Only
          in the signed-in, approved shell: the sign-in and awaiting-approval
          branches above link out ON PURPOSE and must not be intercepted. */}
      <LeaveDashboardGuard />

      <OrganizerPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}

function Sidebar({
  collapsed,
  ready,
  pathname,
}: {
  collapsed: boolean;
  ready: boolean;
  pathname: string;
}) {
  return (
    <aside
      aria-label="Dashboard sections"
      className={cn(
        // Below `lg` the same navigation lives in the slide-in drawer
        // (`MobileMenu`); this fixed rail is the desktop presentation of it.
        'hidden border-r border-white/10 text-white',
        'bg-[linear-gradient(180deg,#1c1240_0%,#120a2b_55%,#0d0720_100%)]',
        'lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col',
        ready && 'transition-[width] duration-base ease-out motion-reduce:transition-none',
        collapsed ? 'lg:w-[4.75rem]' : 'lg:w-sidebar',
      )}
    >
      <div
        className={cn(
          'flex h-[4.5rem] shrink-0 items-center border-b border-white/10',
          collapsed ? 'justify-center px-2' : 'px-5',
        )}
      >
        <Link
          href="/dashboard"
          aria-label="Curatix dashboard"
          className="flex min-w-0 items-center rounded-lg text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
        >
          {collapsed ? <BrandMark title="Curatix" className="h-7 w-auto" /> : <BrandLockup />}
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <SidebarNav pathname={pathname} collapsed={collapsed} />
      </div>
    </aside>
  );
}

// Exported ONLY so a test can render the signed-in header directly. Every
// check that mattered here ran signed-OUT, where the shell short-circuits to
// `SignedOut` and this bar never mounts — which is how a throw inside it
// reached production looking like a healthy deploy.
export function TopBar({
  onOpenSearch,
  onToggleSidebar,
}: {
  onOpenSearch?: () => void;
  onToggleSidebar?: () => void;
} = {}) {
  const pathname = usePathname() ?? '/dashboard';
  const title = organizerPageTitle(pathname);
  return (
    <header className="sticky top-0 z-sticky flex h-[4.5rem] shrink-0 items-center gap-2 border-b border-border bg-white px-4 text-neutral-900 sm:gap-3 lg:px-6 dark:bg-surface dark:text-foreground">
      {/* One hamburger, two jobs: it opens the drawer on a phone or tablet and
          collapses the rail on a desktop. */}
      <MobileMenu />
      <button
        type="button"
        aria-label="Toggle sidebar"
        onClick={onToggleSidebar}
        className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full text-current transition-colors duration-fast hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:inline-flex dark:hover:bg-white/10"
      >
        <Menu className="size-5" aria-hidden />
      </button>

      <h1 className="min-w-0 shrink truncate font-display text-lg font-semibold sm:text-xl">
        {title}
      </h1>

      <span className="flex-1" aria-hidden />

      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search events, bookings and customers"
        className="hidden h-10 w-full max-w-md items-center gap-2 rounded-full border border-border bg-neutral-50 px-4 text-left text-body-sm text-muted-foreground transition-colors duration-fast hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex dark:bg-muted dark:hover:bg-muted/80"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate">Search events, bookings, customers</span>
        <kbd className="hidden rounded border border-border px-1.5 text-caption md:inline">⌘K</kbd>
      </button>
      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search events, bookings and customers"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border text-current transition-colors duration-fast hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
      >
        <Search className="size-4" aria-hidden />
      </button>

      <NotificationBell />

      <AccountButton />
    </header>
  );
}

function AccountButton() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const initials = (user?.full_name || user?.email || '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  return (
    <div className="group relative shrink-0">
      {/* A quiet neutral medallion. The brand gradient that used to fill this
          made the account button the highest-contrast object in the bar —
          louder than the one action the bar is actually for. */}
      <button
        type="button"
        aria-label="Account"
        className="inline-flex h-10 items-center gap-1.5 rounded-full pr-1 text-current transition-colors duration-fast hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-white/10"
      >
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-fuchsia-600 text-caption font-semibold text-white">
          {initials}
        </span>
        <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
      </button>
      <div className="invisible absolute right-0 top-full z-dropdown mt-2 w-56 rounded-xl border border-border bg-elevated p-2 opacity-0 shadow-lg transition-opacity duration-fast group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
        <div className="border-b border-border px-2.5 pb-2 pt-1">
          <p className="truncate text-body-sm font-medium">{user?.full_name || 'Your account'}</p>
          <p className="truncate text-caption text-muted-foreground">{user?.email}</p>
        </div>
        <Link href="/" className={cn(menuRowClass, 'mt-1')}>
          <Ticket className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          Attendee site
        </Link>
        <button
          type="button"
          onClick={() => void signOut().then(() => router.push('/'))}
          className={menuRowClass}
        >
          <LogOut className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          Sign out
        </button>
        <div className="px-1 pt-1">
          <ThemeToggle />
        </div>
      </div>
    </div>
  );
}

// `min-h-control` (44px) rather than padding alone — the same row shape the
// attendee site's account menu uses, so the one control an organizer touches on
// both products behaves identically.
const menuRowClass = cn(
  'flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-body-sm',
  'min-h-control transition-colors duration-fast hover:bg-muted',
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
);

function SignedOut() {
  return (
    <div className="flex min-h-dvh items-center justify-center p-card-lg">
      <div className="flex max-w-md flex-col items-center gap-stack-lg text-center">
        {/* A full viewport holding one heading and one button is the clearest
            place in the product for a drawing: nothing is competing with it,
            and it is the first thing an organizer sees. */}
        <SceneWelcome className="h-32" />
        <h1 className="text-h3">Sign in to your dashboard</h1>
        <Button asChild size="md" className="mt-stack">
          <Link href="/sign-in?next=%2Fdashboard">Sign in</Link>
        </Button>
      </div>
    </div>
  );
}

/**
 * What a non-approved account sees instead of the dashboard.
 *
 * It names WHERE IN THE FLOW they are, because "you do not have access" is
 * useless to somebody who applied yesterday and is waiting on a human. The
 * three states are the three real ones: no organization yet, one submitted and
 * under review, or one created but never submitted.
 */
function AwaitingApproval({ hasOrganization }: { hasOrganization: boolean }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-card-lg">
      <div className="flex max-w-md flex-col items-center gap-stack-lg text-center">
        {/* The spinner medallion that used to sit here implied something was
            LOADING. Nothing is: a human reviews this, over hours or days, and
            an animation that suggests otherwise makes people refresh. The
            drawing says "waiting" without claiming progress. */}
        <SpotListing className="size-28" />
        <h1 className="text-h3">
          {hasOrganization ? 'Your application is with our team' : 'Set up your organization first'}
        </h1>
        <p className="text-body-sm text-muted-foreground">
          {hasOrganization
            ? 'An operator reviews every organization by hand before it can publish events or receive payouts. You will get an email the moment it is decided.'
            : 'The organizer dashboard unlocks once you have created an organization and an operator has approved it.'}
        </p>
        <Button asChild size="md" className="mt-stack">
          <Link href="/account/organizer">
            {hasOrganization ? 'View application status' : 'Create an organization'}
          </Link>
        </Button>
      </div>
    </div>
  );
}
