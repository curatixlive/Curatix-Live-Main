'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LazyMotion, MotionConfig, domAnimation, m } from 'framer-motion';
import { cn } from '@/lib/utils/cn';

export type ProfileTab = { id: string; label: string; href: string; count?: number | null };

/**
 * The sticky section bar. Each tab is its OWN route (linkable, the back button
 * works, and the heavy tabs are not loaded until opened), so the active tab is
 * read from the URL, never from local state.
 *
 * The highlight is ONE element that glides between tabs (`layoutId`), a
 * transform animation only. It sits beneath the site header (z one below it,
 * like the browse filter bar) and scrolls sideways on a phone rather than
 * wrapping, so it never changes height as it pins.
 *
 * There is deliberately no Team, Posts or Videos tab yet: a tab is a promise
 * that a page is behind it.
 */
export function ProfileTabs({ tabs, base }: { tabs: ProfileTab[]; base: string }) {
  const path = usePathname() ?? '';
  const rest = path.startsWith(base) ? path.slice(base.length).replace(/^\/+/, '') : '';
  const segment = rest.split('/')[0] ?? '';
  const active = tabs.find((t) => t.id !== 'overview' && t.id === segment)?.id ?? 'overview';

  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <div className="sticky top-[7.25rem] z-[999] border-y border-border bg-background/90 backdrop-blur">
          <nav
            aria-label="Profile sections"
            className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 py-2 [scrollbar-width:none] sm:px-6"
          >
            {tabs.map((tab) => {
              const isActive = tab.id === active;
              return (
                <Link
                  key={tab.id}
                  href={tab.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-body-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isActive
                      ? 'text-nav-active-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {isActive ? (
                    <m.span
                      layoutId="profile-tab-indicator"
                      aria-hidden
                      className="absolute inset-0 -z-0 rounded-xl bg-nav-active"
                      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                    />
                  ) : null}
                  <span className="relative">{tab.label}</span>
                  {tab.count ? (
                    <span className="relative rounded-full bg-muted px-2 py-0.5 text-caption tabular-nums text-muted-foreground">
                      {tab.count}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>
      </LazyMotion>
    </MotionConfig>
  );
}
