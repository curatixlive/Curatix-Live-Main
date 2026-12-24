'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCoHostedEvents } from '@/lib/api/event-access-admin';
import { fetchManagedOrganizations } from '@/lib/api/community-dashboard';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronsLeft, ChevronsRight, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/shell/theme-toggle';
import { useAuth } from '@/lib/auth/auth-provider';
import { AccountMenu } from '@/components/account/account-menu';
import { useScope } from '@/lib/identity/scope';
import { organizerPageTitle } from '@/lib/organizer/nav';
import { useSidebar } from '@/lib/organizer/use-sidebar';
import {
  isOrganizerWizardRoute,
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
  // A COMMUNITY MANAGER (delegated by an owner, see apps/community) is let in the
  // same way: the server scopes every read to what they were granted, which is
  // the community page and nothing financial.
  const managed = useQuery({
    queryKey: ['community', 'managed-orgs'],
    queryFn: async () => (await fetchManagedOrganizations()).data,
    enabled: status === 'authenticated' && scopeReady && !isOrganizer,
    staleTime: 60_000,
  });
  const isCoHost = (coHosted.data ?? []).length > 0 || (managed.data ?? []).length > 0;
  const coHostResolved = isOrganizer || (!coHosted.isPending && !managed.isPending);
  const { collapsed, ready, toggle } = useSidebar();
  // The wizard's mobile preview frames the preview page in an iframe; inside
  // that frame the page must be bare, with none of the dashboard around it.
  const [framed, setFramed] = React.useState(false);
  React.useLayoutEffect(() => {
    setFramed(
      window.self !== window.top &&
        window.location.pathname === '/dashboard/events/preview' &&
        new URLSearchParams(window.location.search).get('embed') === '1',
    );
  }, []);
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
      <div className="relative flex min-h-dvh items-center justify-center bg-organizer-backdrop">
        <OrganizerBackdrop />
        <p className="relative z-[1] inline-flex items-center gap-2 text-body-sm text-muted-foreground">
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
  if (framed) return <div className="min-h-dvh bg-background">{children}</div>;

  const bleed = FULL_BLEED_ROUTES.has(pathname);
  const wizardRoute = isOrganizerWizardRoute(pathname);

  return (
    <div className="flex min-h-dvh overflow-x-clip bg-organizer-backdrop max-sm:[&_.h-control-sm]:h-control">
      <Sidebar collapsed={collapsed} ready={ready} pathname={pathname} onToggle={toggle} />

      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* No props: the bar is the brand, the bell and the account menu. The
            palette is still opened by ⌘K, which the shell listens for above. */}
        <TopBar onOpenSearch={() => setPaletteOpen(true)} />
        {/* Capped at 1600px and centred — a table stretched across an
            ultrawide is unreadable, not impressive.

            ── EXCEPT WHERE THE PAGE BRINGS ITS OWN WIDTH ──────────────────
            The landing page is built from `Section`/`Container`, which set
            their own gutter and their own max width. Nesting it inside this
            one gives it two of each: a hero that should be full-bleed sits
            inset by 24px inside a 1600px column inside the viewport, and every
            rail below it is gutter-on-gutter. Those routes get a bare `main`
            and lay themselves out. */}
        <div className="relative flex flex-1 flex-col">
          <OrganizerBackdrop />
          <main
            id="organizer-main"
            className={cn(
              'organizer-glass relative z-[1] min-w-0 flex-1',
              bleed ? null : 'px-3 py-4 sm:p-card lg:p-card-lg',
              wizardRoute ? 'pb-6 lg:pb-card-lg' : ORGANIZER_NAV_CLEARANCE,
            )}
          >
            {bleed ? children : <div className="mx-auto w-full max-w-dashboard">{children}</div>}
          </main>
        </div>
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
  onToggle,
}: {
  collapsed: boolean;
  ready: boolean;
  pathname: string;
  onToggle: () => void;
}) {
  return (
    <aside
      aria-label="Dashboard sections"
      // 15% of the screen, as a floor AND a ceiling, so the rail scales with the
      // window instead of staying a fixed 280px. Collapsed it is the icon rail.
      style={collapsed ? undefined : { width: '15vw', minWidth: '15vw', maxWidth: '15vw' }}
      className={cn(
        // Below `lg` the same navigation lives in the slide-in drawer
        // (`MobileMenu`); this fixed rail is the desktop presentation of it.
        'hidden border-r border-white/10 bg-organizer-chrome text-white',
        'lg:sticky lg:top-0 lg:z-20 lg:flex lg:h-dvh lg:flex-col',
        ready && 'transition-[width] duration-base ease-out motion-reduce:transition-none',
        collapsed && 'lg:w-[4.75rem]',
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
          {collapsed ? (
            <BrandMark title="Curatix" className="h-7 w-auto" />
          ) : (
            <BrandLockup onDark />
          )}
        </Link>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4">
        <SidebarNav pathname={pathname} collapsed={collapsed} />
      </div>

      <div className="shrink-0 border-t border-white/10 p-3">
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : undefined}
          className={cn(
            'flex h-11 w-full items-center gap-3 rounded-xl px-3 text-label font-medium text-white/70 transition-colors duration-fast hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400',
            collapsed && 'justify-center px-0',
          )}
        >
          {collapsed ? (
            <ChevronsRight className="size-5 shrink-0" aria-hidden />
          ) : (
            <>
              <ChevronsLeft className="size-5 shrink-0" aria-hidden />
              <span>Collapse</span>
            </>
          )}
        </button>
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
}: {
  onOpenSearch?: () => void;
} = {}) {
  const pathname = usePathname() ?? '/dashboard';
  const { user } = useAuth();
  const name = (user?.full_name || '').trim();
  // The landing page greets the organiser by name; every other screen is named
  // for what it is.
  const title =
    pathname === '/dashboard' && name ? `Welcome back, ${name}` : organizerPageTitle(pathname);
  return (
    <header className="sticky top-0 z-sticky flex h-[4.5rem] shrink-0 items-center gap-1.5 border-b border-white/10 bg-organizer-chrome px-3 text-white sm:gap-3 sm:px-4 lg:px-6">
      <h1 className="min-w-0 shrink truncate font-display text-base font-semibold sm:text-xl">
        {title}
      </h1>

      <span className="flex-1" aria-hidden />

      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search events, bookings and customers"
        className="hidden h-10 w-full max-w-md items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 text-left text-body-sm text-white/80 transition-colors duration-fast hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 sm:flex"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate">Search events, bookings, customers</span>
        <kbd className="hidden rounded border border-white/20 px-1.5 text-caption text-white/75 md:inline">
          ⌘K
        </kbd>
      </button>
      <button
        type="button"
        onClick={onOpenSearch}
        aria-label="Search events, bookings and customers"
        className="inline-flex size-control shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors duration-fast hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 sm:hidden"
      >
        <Search className="size-4" aria-hidden />
      </button>

      <ThemeToggle className="shrink-0 text-white hover:bg-white/10 focus-visible:ring-violet-400" />

      <NotificationBell buttonClassName="border-white/15 bg-white/10 text-white hover:bg-white/15 hover:text-white focus-visible:ring-violet-400" />

      {/* The SAME Profile drawer the customer site opens — one account
          experience for customer, organiser and operator. */}
      <AccountMenu variant="avatar" />
    </header>
  );
}

/** Ambient blurred colour fields behind the organizer workspace (fixed so it spans the full scroll height). */
export function OrganizerBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="aurora-field aurora-field--one" />
      <div className="aurora-field aurora-field--two" />
      <div className="aurora-field aurora-field--three" />
    </div>
  );
}

function SignedOut() {
  return (
    <div className="relative flex min-h-dvh items-center justify-center bg-organizer-backdrop p-card-lg">
      <OrganizerBackdrop />
      <div className="glass-card relative z-[1] flex max-w-md flex-col items-center gap-stack-lg rounded-2xl border p-card-lg text-center shadow-sm backdrop-blur-md">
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
    <div className="relative flex min-h-dvh items-center justify-center bg-organizer-backdrop px-card-lg">
      <OrganizerBackdrop />
      <div className="glass-card relative z-[1] flex max-w-md flex-col items-center gap-stack-lg rounded-2xl border p-card-lg text-center shadow-sm backdrop-blur-md">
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
