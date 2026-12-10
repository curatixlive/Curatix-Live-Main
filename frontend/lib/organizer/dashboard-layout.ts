/**
 * Personal widget layout preferences for the Organiser Dashboard (`/dashboard`).
 *
 * Stored per organiser user + active scope in `localStorage` so no database
 * changes are needed and every organiser starts from the exact same default
 * command-centre arrangement.
 */

export type DashboardWidgetId =
  | 'overview'
  | 'insights'
  | 'sales_performance'
  | 'operations'
  | 'sales_velocity'
  | 'sales_funnel'
  | 'ticket_performance'
  | 'event_performance'
  | 'attendance'
  | 'finance'
  | 'audience'
  | 'recent_activity';

export type DashboardWidgetMeta = {
  id: DashboardWidgetId;
  title: string;
  description: string;
  /** Full-width span in desktop grid (`lg:col-span-12`) vs half-width (`lg:col-span-6`). */
  span: 'full' | 'half';
  /** True when the widget contains revenue/payout data restricted without `finance`. */
  requiresFinance?: boolean;
};

export const DASHBOARD_WIDGET_META: readonly DashboardWidgetMeta[] = [
  {
    id: 'overview',
    title: 'Business Overview',
    description: 'Revenue, bookings, tickets sold and conversion rate at a glance.',
    span: 'full',
  },
  {
    id: 'insights',
    title: 'Business Insights',
    description: 'Actionable deterministic alerts and performance highlights.',
    span: 'full',
  },
  {
    id: 'sales_performance',
    title: 'Sales Performance',
    description: 'Switchable Revenue, Bookings and Tickets trend chart with date filters.',
    span: 'full',
  },
  {
    id: 'operations',
    title: 'Event Operations',
    description: 'Upcoming shows, zero-sale alerts, waitlist demand and pending refunds.',
    span: 'half',
  },
  {
    id: 'sales_velocity',
    title: 'Ticket Sales Velocity',
    description: 'Daily sales run rate, remaining stock and estimated sell-out date.',
    span: 'half',
  },
  {
    id: 'sales_funnel',
    title: 'Sales Funnel',
    description: 'Event views, checkout starts, completed payments and drop-off.',
    span: 'half',
  },
  {
    id: 'ticket_performance',
    title: 'Ticket Type Performance',
    description: 'Sales breakdown across ticket categories including Group Pass metrics.',
    span: 'half',
  },
  {
    id: 'event_performance',
    title: 'Event Performance',
    description: 'Side-by-side comparison of tickets, capacity fill and revenue.',
    span: 'full',
  },
  {
    id: 'attendance',
    title: 'Attendance & Check-in',
    description: 'Admitted guests, show-up percentage, no-shows and refused gate scans.',
    span: 'half',
  },
  {
    id: 'finance',
    title: 'Finance & Settlements',
    description: 'Gross revenue, fees, refund deductions, net payouts and release dates.',
    span: 'half',
    requiresFinance: true,
  },
  {
    id: 'audience',
    title: 'Audience Insights',
    description: 'New vs repeat buyers, lifetime value, locations and community growth.',
    span: 'half',
  },
  {
    id: 'recent_activity',
    title: 'Recent Activity',
    description: 'Live stream of bookings, refunds, gate check-ins and payouts.',
    span: 'half',
  },
] as const;

export const DEFAULT_WIDGET_ORDER: readonly DashboardWidgetId[] = DASHBOARD_WIDGET_META.map(
  (widget) => widget.id,
);

export type DashboardLayoutPrefs = {
  order: DashboardWidgetId[];
  hidden: DashboardWidgetId[];
};

const VALID_IDS = new Set<DashboardWidgetId>(DEFAULT_WIDGET_ORDER);
const STORAGE_PREFIX = 'curatix.dashboard.layout.v1';

export function dashboardLayoutStorageKey(userId?: string | null, orgId?: string | null): string {
  const userPart = userId || 'anon';
  const orgPart = orgId || 'all';
  return `${STORAGE_PREFIX}:${userPart}:${orgPart}`;
}

export function defaultDashboardLayout(): DashboardLayoutPrefs {
  return {
    order: [...DEFAULT_WIDGET_ORDER],
    hidden: [],
  };
}

/**
 * Normalizes any persisted order/hidden array against the canonical widget set so
 * newly added widgets appear and corrupt/stale entries are dropped cleanly.
 */
export function normalizeDashboardLayout(
  raw: Partial<DashboardLayoutPrefs> | null | undefined,
): DashboardLayoutPrefs {
  if (!raw) return defaultDashboardLayout();
  const seen = new Set<DashboardWidgetId>();
  const order: DashboardWidgetId[] = [];

  for (const id of Array.isArray(raw.order) ? raw.order : []) {
    if (VALID_IDS.has(id) && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const id of DEFAULT_WIDGET_ORDER) {
    if (!seen.has(id)) order.push(id);
  }

  const hiddenSet = new Set<DashboardWidgetId>();
  for (const id of Array.isArray(raw.hidden) ? raw.hidden : []) {
    if (VALID_IDS.has(id)) hiddenSet.add(id);
  }

  return { order, hidden: [...hiddenSet] };
}

export function loadDashboardLayout(
  userId?: string | null,
  orgId?: string | null,
): DashboardLayoutPrefs {
  if (typeof window === 'undefined') return defaultDashboardLayout();
  try {
    const raw = window.localStorage.getItem(dashboardLayoutStorageKey(userId, orgId));
    if (!raw) return defaultDashboardLayout();
    return normalizeDashboardLayout(JSON.parse(raw) as Partial<DashboardLayoutPrefs>);
  } catch {
    return defaultDashboardLayout();
  }
}

export function saveDashboardLayout(
  userId: string | null | undefined,
  orgId: string | null | undefined,
  prefs: DashboardLayoutPrefs,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      dashboardLayoutStorageKey(userId, orgId),
      JSON.stringify(normalizeDashboardLayout(prefs)),
    );
  } catch {
    // Private browsing or quota limits must never break dashboard rendering.
  }
}

export function toggleWidgetVisibility(
  prefs: DashboardLayoutPrefs,
  id: DashboardWidgetId,
): DashboardLayoutPrefs {
  const isHidden = prefs.hidden.includes(id);
  return {
    ...prefs,
    hidden: isHidden ? prefs.hidden.filter((item) => item !== id) : [...prefs.hidden, id],
  };
}

export function moveWidgetInOrder(
  order: readonly DashboardWidgetId[],
  id: DashboardWidgetId,
  direction: 'up' | 'down',
): DashboardWidgetId[] {
  const idx = order.indexOf(id);
  if (idx === -1) return [...order];
  const nextIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (nextIdx < 0 || nextIdx >= order.length) return [...order];
  const copy = [...order];
  const [moved] = copy.splice(idx, 1);
  copy.splice(nextIdx, 0, moved);
  return copy;
}
