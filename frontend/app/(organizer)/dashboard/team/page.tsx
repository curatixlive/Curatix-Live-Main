import * as React from 'react';
import type { Metadata } from 'next';
import { TeamAndCrew } from '@/components/organizer/team-and-crew';

export const metadata: Metadata = { title: 'Team & Crew' };

/**
 * The people who run every event (team) and the people on stage (crew) — one
 * page, switched with `?tab=crew`. `/dashboard/crew` redirects here.
 */
export default function OrganizerTeamPage() {
  return (
    <React.Suspense fallback={null}>
      <TeamAndCrew />
    </React.Suspense>
  );
}
