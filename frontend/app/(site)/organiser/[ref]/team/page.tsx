import { notFound } from 'next/navigation';
import { TeamGrid } from '@/components/community/team/team-grid';
import { ProfileBody, ProfileSection } from '@/components/community/profile/sections';
import { fetchTeamSafe } from '@/lib/api/community-showcase';
import { loadCommunity } from '@/lib/community/load';
import { parseOrganiserRef } from '@/lib/community/ref';

export const revalidate = 60;

export default async function OrganiserTeam(props: { params: Promise<{ ref: string }> }) {
  const { ref } = await props.params;
  const id = parseOrganiserRef(ref);
  const data = id ? await loadCommunity(id) : null;
  if (!data) notFound();
  const team = await fetchTeamSafe(data.organization.id);
  return (
    <ProfileBody>
      <ProfileSection id="team" title="The team" kicker="People">
        {team.length === 0 ? (
          <p className="text-body text-muted-foreground">
            {data.organization.name} has not introduced their team yet.
          </p>
        ) : (
          <TeamGrid members={team} />
        )}
      </ProfileSection>
    </ProfileBody>
  );
}
