'use client';

import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api/client';
import type { Paginated } from '@/lib/api/types';
import { useAuth } from '@/lib/auth/auth-provider';

/**
 * The active SCOPE: whose hat the signed-in person is currently wearing.
 *
 * ── ONE IDENTITY, MANY SCOPES ─────────────────────────────────────────────
 *
 * There is one account and one session. "Personal", "Acme Events" and
 * "Console" are not separate logins — they are different sets of permissions
 * on the same `/auth/me`. Switching therefore NEVER touches the token; it only
 * changes which navigation and which data the UI asks for. That is the whole
 * reason this is a client-side preference rather than a server round trip.
 *
 * ── WHY THE SCOPE IS REMEMBERED, AND WHY IT IS VERIFIED ───────────────────
 *
 * An organizer who works in one organization all day should land back in it.
 * But a remembered id is a CLAIM, not proof: an organization can be handed to
 * someone else, renamed, or soft-deleted between sessions. So the stored id is
 * resolved against the live list on every load, and silently falls back to
 * personal if it no longer resolves — never a broken header showing an
 * organization the API will refuse to serve.
 *
 * ── AVAILABLE SCOPES ARE DERIVED FROM DATA, NOT FROM A ROLE FLAG ──────────
 *
 * `GET /organizations/` returns exactly the organizations this person owns, so
 * the switcher cannot offer one they cannot use. `is_staff` on `/auth/me`
 * decides whether Console appears. Both are server truths; the menu is a
 * projection of them, never a source.
 */

const STORAGE_KEY = 'ee-active-scope';

/** What `GET /organizations/` returns — the SUMMARY serializer, not the
    detail one. `owner_id` and `payout_account_id` are deliberately absent
    here: the list is only ever the caller's own, so ownership is implied,
    and a payout account id has no business in a navigation menu. */
export type Organization = {
  id: string;
  name: string;
  logo_url: string;
  verified_level: 'unverified' | 'pending' | 'verified';
  /**
   * Whether payouts can reach this organization.
   *
   * This used to be declared as `payout_account_id: string`, described as
   * "already on the list payload". It was not: the summary serializer has
   * never carried it, so the value was always `undefined` and the account
   * screen's `Boolean(...)` check was permanently false — the control read
   * "Add payout account" even for organizations that had linked one.
   *
   * It is a BOOLEAN, not the id, because nothing renders the id and the same
   * serializer family feeds a shared, cached payload that any signed-in reader
   * can fetch. See OrganizationDetailSerializer for the leak that came from.
   */
  payout_account_linked: boolean;
  created_at: string;
};

export type Scope = { kind: 'personal' } | { kind: 'organization'; organization: Organization };

/** Stored when somebody chooses Personal ON PURPOSE, so "never chose" and "chose
 *  personal" can be told apart. */
const PERSONAL = 'personal';

/**
 * Which scope applies for a stored choice and the live organisation list.
 *
 * An approved organizer who has not chosen anything lands in their FIRST
 * organisation, not in a combined personal view: the dashboard's figures are per
 * organisation, and a default that quietly merges every organisation on the
 * account is how one company's numbers end up on another's screen. Personal
 * stays available, as an explicit choice.
 */
export function resolveScope(storedId: string | null, organizations: Organization[]): Scope {
  if (storedId === PERSONAL) return { kind: 'personal' };
  const match = storedId
    ? organizations.find((organization) => organization.id === storedId)
    : undefined;
  if (match) return { kind: 'organization', organization: match };
  const first = organizations.find((organization) => organization.verified_level === 'verified');
  return first ? { kind: 'organization', organization: first } : { kind: 'personal' };
}

export function useOrganizations() {
  const { status } = useAuth();
  return useQuery({
    queryKey: ['identity', 'organizations'],
    queryFn: () => api.get<Paginated<Organization>>('/organizations/'),
    // Only ask once there is a session — an anonymous call would 401 and the
    // retry would be noise on every public page.
    enabled: status === 'authenticated',
    staleTime: 60_000,
  });
}

export function useScope() {
  const { user, isAdmin } = useAuth();
  const query = useOrganizations();
  const organizations = React.useMemo(() => query.data?.data ?? [], [query.data]);

  const client = useQueryClient();
  const [storedId, setStoredId] = React.useState<string | null>(null);
  const [ready, setReady] = React.useState(false);

  // Read after mount: the server has no localStorage, so reading during render
  // would be a hydration mismatch.
  React.useEffect(() => {
    try {
      setStoredId(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      // Private mode. Personal scope is a fine default.
    }
    setReady(true);
  }, []);

  // The stored id is verified against the live list, never trusted.
  const active: Scope = React.useMemo(
    () => resolveScope(storedId, organizations),
    [storedId, organizations],
  );

  // The API layer reads the choice from storage, so a DEFAULTED organisation has
  // to be written down too, or the header would say one company while every
  // request went out unscoped.
  const activeOrganizationId = active.kind === 'organization' ? active.organization.id : null;
  React.useEffect(() => {
    if (!ready || query.isPending || !activeOrganizationId) return;
    try {
      if (window.localStorage.getItem(STORAGE_KEY) !== activeOrganizationId) {
        window.localStorage.setItem(STORAGE_KEY, activeOrganizationId);
        void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'identity' });
      }
    } catch {
      // Not being able to remember it does not change what is shown.
    }
  }, [ready, query.isPending, activeOrganizationId, client]);

  const switchTo = React.useCallback(
    (next: Scope) => {
      const id = next.kind === 'organization' ? next.organization.id : PERSONAL;
      setStoredId(id);
      try {
        window.localStorage.setItem(STORAGE_KEY, id);
      } catch {
        // Not being able to remember it is not a reason to refuse the switch.
      }
      // Every dashboard list and total is read per organisation, so a switch
      // must re-ask rather than keep showing the previous company's figures.
      void client.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== 'identity',
      });
    },
    [client],
  );

  return {
    user,
    isAdmin,
    /** True once auth AND the organization list have both resolved. */
    ready: ready && !query.isPending,
    /**
     * Every organization this person owns, whatever its state — what the
     * "Host events" page lists, including the ones still awaiting review.
     */
    organizations,
    /**
     * An ORGANIZER is somebody an operator has APPROVED, not merely somebody
     * who filled in a form.
     *
     * This was `organizations.length > 0`, which made creating an
     * organization sufficient — so a brand-new, unverified, never-reviewed
     * account got the full organizer dashboard, the scope switcher and the
     * performer studio the moment it typed a name. The admin approval queue
     * existed and decided nothing.
     *
     * `verified` is the only level an operator can grant (`unverified` and
     * `pending` are both pre-decision), so it is the only one that unlocks
     * anything. The gate is enforced SERVER-SIDE on every endpoint that
     * matters — publishing, payouts, moderation — and this makes the
     * navigation agree with it instead of offering doors that 403.
     */
    isOrganizer: organizations.some((organization) => organization.verified_level === 'verified'),
    /** Owns at least one organization, approved or not — drives "your
        application is being reviewed" states rather than access. */
    hasOrganization: organizations.length > 0,
    active,
    switchTo,
  };
}

// Lives in `lib/identity/initials` now — a pure module with no imports, so
// `components/ui/avatar` can use it without pulling react-query, the API client
// and the auth provider into the design system. Re-exported here so every
// existing `initialsOf` import keeps resolving to the SAME implementation.
export { initialsOf } from './initials';
