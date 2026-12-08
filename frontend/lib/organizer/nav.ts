import {
  Activity,
  BadgePercent,
  BarChart3,
  CalendarPlus,
  LayoutDashboard,
  Globe2,
  Megaphone,
  MessageSquare,
  QrCode,
  Receipt,
  Star,
  Ticket,
  Undo2,
  Users,
  UserCog,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

/**
 * The organizer dashboard's navigation, declared once.
 *
 * Sidebar, breadcrumbs and the ⌘K palette all read this list, so a section is
 * added in one place and can never appear in the sidebar but not in search.
 *
 * **Every destination here is built and backed by a real endpoint.** The brief
 * asked for several more sections — Settings, Coupons, Promotions, Team,
 * Messages, Reviews and Support. Promotions is here NOW, because `apps/coupons`
 * shipped and there is a real list behind it; Settings is partly backed (the
 * organization profile, verification and payout account); the rest have no
 * backend at all.
 * None is listed here until its page exists, because a nav item that 404s — or
 * that leads to a permanently empty screen — teaches an organizer to distrust
 * the whole dashboard, which is the same rule the operator console follows.
 * `frontend/BACKLOG.md` tracks each one.
 *
 * **Notifications is deliberately absent**, and it is the most tempting one to
 * fake. There is no per-organizer notification store: `notifications` is an
 * internal, event-driven module with no HTTP surface and no read/unread state,
 * so a bell icon here could only ever show a list this client invented and
 * "marked read" in its own localStorage. What an organizer actually needs from
 * a notification centre — what is wrong and what changed — is answered by the
 * attention panel and the activity timeline, both of which read real rows.
 * BACKLOG "Organizer notification centre" specifies the model it would need.
 */

export type OrganizerSection = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** What this page is, for the palette's second line. */
  hint: string;
};

export const ORGANIZER_SECTIONS: OrganizerSection[] = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    hint: "Today's revenue, bookings, tickets and activity",
  },
  {
    href: '/dashboard/events',
    label: 'Events',
    icon: Ticket,
    hint: 'Every event you run, with capacity, sales and revenue',
  },
  {
    href: '/dashboard/events/new',
    label: 'Create event',
    icon: CalendarPlus,
    // EIGHT. The wizard is basics, venue, schedule, tickets, media, details,
    // search, review — `STEPS` in `wizard/model.ts`, and a test pins this
    // string to its length. It said six, which is the count from before search
    // and details were added: the sidebar and the ⌘K palette both promised a
    // shorter job than the form actually is.
    hint: 'Eight steps, saved as you type',
  },
  {
    href: '/dashboard/bookings',
    label: 'Bookings',
    icon: Receipt,
    hint: 'Orders across your events, by customer or payment reference',
  },
  {
    href: '/dashboard/crew',
    label: 'Crew',
    icon: UsersRound,
    hint: 'The people you put on stage, reusable across every event',
  },
  {
    href: '/dashboard/team',
    label: 'Team',
    icon: UserCog,
    hint: 'People who help run every event, and what each can see',
  },
  {
    href: '/dashboard/customers',
    label: 'Customers',
    icon: Users,
    hint: 'Who buys from you, what they are worth, and their history',
  },
  {
    href: '/dashboard/promotions',
    label: 'Promotions',
    icon: BadgePercent,
    hint: 'Discount codes for your events, and how much of each is gone',
  },
  {
    href: '/dashboard/community',
    label: 'Community page',
    icon: Globe2,
    hint: 'Your public page: about text, banner, followers and ratings',
  },
  {
    href: '/dashboard/campaigns',
    label: 'Campaigns',
    icon: Megaphone,
    hint: 'Your best customers, where crowds come, and promotion emails',
  },
  {
    href: '/dashboard/analytics',
    label: 'Analytics',
    icon: BarChart3,
    hint: 'Revenue and booking trends, conversion, repeat rate',
  },
  {
    href: '/dashboard/check-in',
    label: 'Check-in',
    icon: QrCode,
    hint: 'Scan tickets at the gate, with live attendance',
  },
  {
    href: '/dashboard/payouts',
    label: 'Payouts',
    icon: Wallet,
    hint: 'What has settled, what is owed, and when it releases',
  },
  {
    href: '/dashboard/refunds',
    label: 'Refunds',
    icon: Undo2,
    hint: 'Money already returned, and why',
  },
  {
    href: '/dashboard/reviews',
    label: 'Reviews',
    icon: Star,
    hint: 'What attendees said about your events',
  },
  {
    href: '/dashboard/support',
    label: 'Support',
    icon: MessageSquare,
    hint: 'Questions customers asked about your events',
  },
  {
    href: '/dashboard/activity',
    label: 'Activity',
    icon: Activity,
    hint: 'One timeline across bookings, refunds, gates and payouts',
  },
];

/** The trail for a path, derived rather than declared per page. */
export function organizerBreadcrumbs(pathname: string): { label: string; href?: string }[] {
  const trail: { label: string; href?: string }[] = [{ label: 'Dashboard', href: '/dashboard' }];
  if (pathname === '/dashboard') return trail;

  // Longest match wins, so /dashboard/events/new resolves to "Create event"
  // rather than to "Events" plus a bare segment.
  const match = [...ORGANIZER_SECTIONS]
    .filter((section) => section.href !== '/dashboard' && pathname.startsWith(section.href))
    .sort((a, b) => b.href.length - a.href.length)[0];

  if (match) {
    trail.push(
      pathname === match.href ? { label: match.label } : { label: match.label, href: match.href },
    );
  }
  if (match && pathname !== match.href) {
    const rest = pathname.slice(match.href.length).split('/').filter(Boolean);
    // Ids are not labels. A uuid in a breadcrumb is noise; the page itself
    // shows what it is about.
    const tail = rest.filter((segment) => !/^[0-9a-f-]{20,}$/i.test(segment));
    for (const segment of tail) {
      trail.push({ label: segment.replace(/-/g, ' ') });
    }
  }
  return trail;
}

export function isSectionActive(pathname: string, href: string): boolean {
  if (href === '/dashboard') return pathname === '/dashboard';
  // /dashboard/events must not light up while on /dashboard/events/new.
  if (href === '/dashboard/events') {
    return pathname === '/dashboard/events' || /^\/dashboard\/events\/(?!new)/.test(pathname);
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * The sidebar's grouped structure: five categories, in this order, with these
 * labels. It is a VIEW over `ORGANIZER_SECTIONS` (hrefs and icons come from
 * there), so a route is declared once and the ⌘K palette still reads the flat
 * list. Dashboard and Support are reachable by the logo and the palette; the
 * grouped sidebar deliberately lists only the items below.
 */
export type OrganizerNavGroup = {
  id: string;
  label: string;
  icon: LucideIcon;
  items: { href: string; label: string; icon: LucideIcon }[];
};

const sectionIcon = (href: string): LucideIcon =>
  ORGANIZER_SECTIONS.find((section) => section.href === href)?.icon ?? LayoutDashboard;

const navItem = (href: string, label: string) => ({ href, label, icon: sectionIcon(href) });

/** Dashboard stands alone above every group, so it is never behind a chevron. */
export const ORGANIZER_NAV_HOME = navItem('/dashboard', 'Dashboard');

export const ORGANIZER_NAV_GROUPS: OrganizerNavGroup[] = [
  {
    id: 'event',
    label: 'Event',
    icon: Ticket,
    items: [
      navItem('/dashboard/events', 'All Events'),
      navItem('/dashboard/events/new', 'Create Event'),
      navItem('/dashboard/community', 'Community Page'),
    ],
  },
  {
    id: 'business',
    label: 'Business',
    icon: Receipt,
    items: [
      navItem('/dashboard/bookings', 'Bookings'),
      navItem('/dashboard/customers', 'Customers'),
      navItem('/dashboard/promotions', 'Promotions'),
      navItem('/dashboard/campaigns', 'Campaigns'),
    ],
  },
  {
    id: 'operations',
    label: 'Operations',
    icon: UserCog,
    items: [
      navItem('/dashboard/crew', 'Crew'),
      navItem('/dashboard/team', 'Team'),
      navItem('/dashboard/check-in', 'Check-in'),
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    icon: Wallet,
    items: [navItem('/dashboard/payouts', 'Payouts'), navItem('/dashboard/refunds', 'Refunds')],
  },
  {
    id: 'insights',
    label: 'Insights',
    icon: BarChart3,
    items: [
      navItem('/dashboard/analytics', 'Analytics'),
      navItem('/dashboard/reviews', 'Reviews'),
      navItem('/dashboard/activity', 'Activity'),
    ],
  },
];

/** The header's page title for a path — the longest matching section wins. */
export function organizerPageTitle(pathname: string): string {
  if (pathname === '/dashboard') return 'Dashboard';
  const match = [...ORGANIZER_SECTIONS]
    .filter((section) => section.href !== '/dashboard' && isSectionActive(pathname, section.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
  if (!match) return 'Dashboard';
  const grouped = ORGANIZER_NAV_GROUPS.flatMap((group) => group.items).find(
    (item) => item.href === match.href,
  );
  return grouped?.label ?? match.label;
}
