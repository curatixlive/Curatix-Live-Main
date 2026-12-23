import type { Metadata } from 'next';
import { AnnouncementsAdmin } from '@/components/admin/announcements-admin';

export const metadata: Metadata = { title: 'Announcements' };

export default function AdminAnnouncementsPage() {
  return (
    <>
      <h1 className="sr-only">Announcements</h1>
      <AnnouncementsAdmin />
    </>
  );
}
