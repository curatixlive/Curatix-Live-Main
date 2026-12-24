'use client';

import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { CommunityEditor } from '@/components/organizer/community-editor';
import { Panel } from '@/components/organizer/primitives';
import { CompletenessCard } from './completeness-card';

/**
 * Profile: the strength checklist, then the existing editor (about text, banner,
 * socials, live preview). The editor writes organisation fields, which stay
 * OWNER-ONLY — a community manager sees the checklist and is told who edits it.
 */
export function ProfileSection() {
  const org = useCommunityOrg();
  return (
    <div className="flex flex-col gap-stack">
      <CompletenessCard />
      {org.isOwner ? (
        <CommunityEditor />
      ) : (
        <Panel title="Profile details">
          <p className="p-card text-body-sm text-muted-foreground">
            The name, logo, banner, about text and links of {org.name} are changed by its owner. You
            can manage posts, videos, events, team and reviews from the tabs above.
          </p>
        </Panel>
      )}
    </div>
  );
}
