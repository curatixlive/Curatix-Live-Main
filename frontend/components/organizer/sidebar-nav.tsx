'use client';

import * as React from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { ORGANIZER_NAV_GROUPS, isSectionActive } from '@/lib/organizer/nav';
import { cn } from '@/lib/utils/cn';

const STORAGE_KEY = 'ee-organizer-nav-groups';

/**
 * The grouped navigation, written once and rendered in two places: the fixed
 * desktop sidebar and the phone's slide-in drawer. Two copies of a nav is how
 * a link ends up in one and not the other.
 *
 * Each category opens and closes on its own, and the choice is remembered. The
 * category holding the current page is always opened on arrival, so "where am
 * I" is never hidden behind a closed chevron. In the collapsed (icon) rail the
 * categories have no room for a heading, so every destination is shown as an
 * icon with a thin rule between groups.
 */
export function SidebarNav({
  pathname,
  collapsed = false,
  onNavigate,
}: {
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const [closed, setClosed] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setClosed(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      // Unreadable storage: everything starts open, which is a fine default.
    }
  }, []);

  const toggle = (id: string) =>
    setClosed((current) => {
      const next = { ...current, [id]: !current[id] };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Not being able to remember it is not a reason to refuse to do it.
      }
      return next;
    });

  // Land on a page inside a closed category and it opens itself.
  React.useEffect(() => {
    const owner = ORGANIZER_NAV_GROUPS.find((group) =>
      group.items.some((item) => isSectionActive(pathname, item.href)),
    );
    if (owner) setClosed((current) => (current[owner.id] ? { ...current, [owner.id]: false } : current));
  }, [pathname]);

  return (
    <nav aria-label="Dashboard sections" className="flex flex-col gap-1">
      {ORGANIZER_NAV_GROUPS.map((group, index) => {
        const open = collapsed || !closed[group.id];
        const panelId = `nav-group-${group.id}`;
        return (
          <div key={group.id} className={cn(collapsed && index > 0 && 'mt-1 border-t border-white/10 pt-2')}>
            {collapsed ? null : (
              <button
                type="button"
                onClick={() => toggle(group.id)}
                aria-expanded={open}
                aria-controls={panelId}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-caption font-semibold uppercase tracking-wider text-white/50 transition-colors duration-fast hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
              >
                {group.label}
                <ChevronDown
                  className={cn('size-4 transition-transform duration-fast', !open && '-rotate-90')}
                  aria-hidden
                />
              </button>
            )}
            {open ? (
              <ul id={panelId} className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const active = isSectionActive(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          'flex h-11 items-center gap-3 rounded-xl px-3 text-label transition-all duration-fast',
                          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400',
                          active
                            ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow-lg shadow-violet-500/40'
                            : 'text-white/70 hover:bg-white/10 hover:text-white',
                          collapsed && 'justify-center px-0',
                        )}
                      >
                        <item.icon className="size-5 shrink-0" aria-hidden />
                        <span className={cn('truncate', collapsed && 'sr-only')}>{item.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
