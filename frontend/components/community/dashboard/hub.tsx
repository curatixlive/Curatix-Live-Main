'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ExternalLink } from 'lucide-react';
import { organiserPath } from '@/lib/community/ref';
import {
  CommunityOrgProvider,
  useCommunityOrgState,
  type CommunityOrg,
} from '@/lib/community/dashboard-org';
import { cn } from '@/lib/utils/cn';
import { Button } from '@/components/ui/button';
import { EmptyState, Skeleton } from '@/components/organizer/primitives';

const SECTIONS = [
  { href: '/dashboard/community', label: 'Profile' },
  { href: '/dashboard/community/posts', label: 'Posts' },
  { href: '/dashboard/community/videos', label: 'Videos' },
  { href: '/dashboard/community/events', label: 'Events' },
  { href: '/dashboard/community/team', label: 'Team' },
  { href: '/dashboard/community/reviews', label: 'Reviews' },
  { href: '/dashboard/community/analytics', label: 'Analytics' },
] as const;

/**
 * The frame for every `/dashboard/community/*` screen: which organisation it is
 * acting for, the seven sections, and a link to the public page.
 *
 * Sections are ROUTES (not client state) so each is linkable, survives a reload
 * and keeps the browser's back button honest. The `?org=` choice is carried on
 * every link, so a delegate who manages two pages does not silently flip.
 */
export function CommunityHub({ children }: { children: React.ReactNode }) {
  const state = useCommunityOrgState();
  const pathname = usePathname();
  const router = useRouter();

  if (state.status === 'loading') {
    return (
      <div className="flex flex-col gap-stack" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (state.status === 'none') {
    return (
      <EmptyState
        title="No community page yet"
        body="Create an organisation first, or ask its owner to make you a community manager."
      />
    );
  }
  if (state.status === 'choose') {
    return (
      <div className="flex max-w-lg flex-col gap-stack">
        <h1 className="text-h3 font-bold">Which page do you want to manage?</h1>
        <ul className="flex flex-col gap-2">
          {state.choices.map((c) => (
            <li key={c.id}>
              <Button
                variant="outline"
                className="w-full justify-between"
                onClick={() => router.push(`${pathname}?org=${c.id}`)}
              >
                {c.name}
                <span className="text-caption text-muted-foreground">
                  {c.isOwner ? 'Owner' : 'Community manager'}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const { org, choices } = state;
  const qs = choices.length > 1 ? `?org=${org.id}` : '';
  return (
    <CommunityOrgProvider value={org}>
      <div className="flex flex-col gap-stack">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-h3 font-bold">Community</h1>
            <p className="text-body-sm text-muted-foreground">
              {org.name} ·{' '}
              {org.isOwner ? 'You are the owner' : 'You are a community manager for this page'}
            </p>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link
              href={organiserPath({ id: org.id, slug: org.slug })}
              target="_blank"
              rel="noopener"
            >
              View public page <ExternalLink className="ml-1.5 size-4" aria-hidden />
            </Link>
          </Button>
        </header>
        <nav aria-label="Community sections" className="-mx-1 overflow-x-auto px-1">
          <ul className="flex min-w-max gap-1 border-b border-border">
            {[
              ...SECTIONS,
              ...(org.isOwner ? [{ href: '/dashboard/community/access', label: 'Access' }] : []),
            ].map((s) => {
              const active =
                s.href === '/dashboard/community'
                  ? pathname === s.href
                  : pathname.startsWith(s.href);
              return (
                <li key={s.href}>
                  <Link
                    href={`${s.href}${qs}`}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      '-mb-px inline-flex h-10 items-center border-b-2 px-3 text-body-sm font-medium',
                      active
                        ? 'border-primary text-foreground'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {s.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {children}
      </div>
    </CommunityOrgProvider>
  );
}

export type { CommunityOrg };
