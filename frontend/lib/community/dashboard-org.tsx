'use client';

import * as React from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { fetchManagedOrganizations } from '@/lib/api/community-dashboard';
import { useActiveOrganization } from '@/lib/organizer/active-organization';

export type CommunityOrg = {
  id: string;
  name: string;
  slug: string;
  /** The owner can edit the profile and the managers list; a delegate cannot. */
  isOwner: boolean;
};

export type CommunityOrgState =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'choose'; choices: CommunityOrg[] }
  | { status: 'ready'; org: CommunityOrg; choices: CommunityOrg[] };

/**
 * WHICH organisation the community dashboard is acting for.
 *
 * Owners get the dashboard-wide scope the rest of the console uses. A delegate
 * (a community manager) has no owned organisation, so theirs come from
 * `/community/managed-organizations`, picked with `?org=` when there are
 * several. When two candidates exist and none is chosen the screen ASKS rather
 * than guessing — a guess here would put a post under the wrong brand.
 */
export function useCommunityOrgState(): CommunityOrgState {
  const owned = useActiveOrganization();
  const wanted = useSearchParams().get('org');
  const managed = useQuery({
    queryKey: ['community', 'managed-orgs'],
    queryFn: async () => (await fetchManagedOrganizations()).data,
    staleTime: 60_000,
  });

  return React.useMemo<CommunityOrgState>(() => {
    if (!owned.ready || managed.isPending) return { status: 'loading' };
    const choices: CommunityOrg[] = [
      ...owned.organizations.map((o) => ({
        id: o.id,
        name: o.name,
        slug: '',
        isOwner: true,
      })),
      ...(managed.data ?? [])
        .filter((m) => !owned.organizations.some((o) => o.id === m.id))
        .map((m) => ({ id: m.id, name: m.name, slug: m.slug, isOwner: false })),
    ];
    if (choices.length === 0) return { status: 'none' };
    const fromUrl = wanted ? choices.find((c) => c.id === wanted) : undefined;
    const fromScope = owned.organization
      ? choices.find((c) => c.id === owned.organization!.id)
      : undefined;
    const only = choices.length === 1 ? choices[0] : undefined;
    const org = fromUrl ?? fromScope ?? only;
    return org ? { status: 'ready', org, choices } : { status: 'choose', choices };
  }, [
    owned.ready,
    owned.organizations,
    owned.organization,
    managed.isPending,
    managed.data,
    wanted,
  ]);
}

const Ctx = React.createContext<CommunityOrg | null>(null);
export const CommunityOrgProvider = Ctx.Provider;

/** The organisation a section acts for. Only call below `CommunityHub`. */
export function useCommunityOrg(): CommunityOrg {
  const org = React.useContext(Ctx);
  if (!org) throw new Error('useCommunityOrg must be used inside <CommunityHub>');
  return org;
}
