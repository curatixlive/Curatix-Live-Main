import * as React from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ProfileBeacon } from '@/components/analytics/profile-beacon';
import { ProfileHeader } from '@/components/community/profile/profile-header';
import { fetchTeamSafe, fetchVideosSafe } from '@/lib/api/community-showcase';
import { ProfileTabs, type ProfileTab } from '@/components/community/profile/profile-tabs';
import { loadCommunity } from '@/lib/community/load';
import { organiserPath, parseOrganiserRef } from '@/lib/community/ref';
import { JsonLd, organizationJsonLd } from '@/lib/seo/json-ld';
import { SITE_URL, pageMetadata } from '@/lib/seo/metadata';

/**
 * `/organiser/{slug}-{uuid}` — the organiser's public profile (Phase 1a).
 *
 * The UUID is the identity: an old slug keeps resolving after a rename, and a
 * bare uuid works too. This is the CANONICAL profile URL: `middleware.ts` 308s
 * the legacy `/organizers/{id}` and any stale slug here, and this page's
 * `rel=canonical` and structured data name the same URL.
 */
type Params = { ref: string };

export async function generateMetadata(props: { params: Promise<Params> }): Promise<Metadata> {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) return { title: 'Organiser not found', robots: { index: false } };
  const { organization: org } = data;
  return {
    ...pageMetadata(
      `${org.name} — events and community`,
      (org.tagline || org.bio || `Upcoming and past events from ${org.name}.`).slice(0, 160),
    ),
    alternates: { canonical: `${SITE_URL}${organiserPath(org)}` },
  };
}

export default async function OrganiserProfileLayout(props: {
  children: React.ReactNode;
  params: Promise<Params>;
}) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const org = data.organization;
  const base = organiserPath(org);
  const [videos, team] = await Promise.all([fetchVideosSafe(org.id), fetchTeamSafe(org.id)]);
  const tabs: ProfileTab[] = [
    { id: 'overview', label: 'Overview', href: base },
    { id: 'events', label: 'Events', href: `${base}/events`, count: org.events_count },
    {
      id: 'reviews',
      label: 'Reviews',
      href: `${base}/reviews`,
      count: data.reviews.count,
    },
    { id: 'posts', label: 'Posts', href: `${base}/posts` },
    // A tab is a promise that a page is behind it: absent until there is something.
    ...(videos.length > 0
      ? [{ id: 'videos', label: 'Videos', href: `${base}/videos`, count: videos.length }]
      : []),
    ...(team.length > 0
      ? [{ id: 'team', label: 'Team', href: `${base}/team`, count: team.length }]
      : []),
    { id: 'about', label: 'About', href: `${base}/about` },
    { id: 'forum', label: 'Discussion', href: `${base}/forum` },
  ];
  return (
    <div className="flex flex-col pb-section">
      <JsonLd
        data={organizationJsonLd({
          name: org.name,
          url: `${SITE_URL}${base}`,
          logo: org.logo_url || undefined,
          sameAs: [
            org.website,
            org.facebook,
            org.socials.instagram,
            org.socials.youtube,
            org.socials.x,
          ],
        })}
      />
      <ProfileHeader org={org} reviews={data.reviews} returnTo={base} />
      <ProfileTabs tabs={tabs} base={base} />
      {/* After hydration, fire-and-forget: the page never waits on it. */}
      <ProfileBeacon organizationId={org.id} />
      {props.children}
    </div>
  );
}
