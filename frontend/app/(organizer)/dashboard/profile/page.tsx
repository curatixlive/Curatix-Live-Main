import type { Metadata } from 'next';
import { OrganizationName } from '@/components/organizer/organization-name';
import { ProfileEditor } from '@/components/account/profile-editor';

export const metadata: Metadata = { title: 'Profile' };

/**
 * The organizer's own profile: name, phone, date of birth, photo and the other
 * personal details, editable whenever they like. Email is shown but is NOT
 * editable — it is the sign-in identity and where every message is delivered,
 * so changing it needs a re-verification flow rather than a form field.
 *
 * It renders the SAME editor the customer site's settings use, so the two can
 * never drift apart. (The organisation's own details are a different thing and
 * live under Community page and Billing.)
 */
export default function OrganizerProfilePage() {
  return (
    <div className="flex flex-col gap-block">
      <h1 className="text-h3">Profile</h1>
      <OrganizationName />
      <ProfileEditor />
    </div>
  );
}
