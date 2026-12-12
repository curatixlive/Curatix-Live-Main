import type { Metadata } from 'next';
import { AdminOrganizationDetail } from '@/components/admin/organization-detail';

/** `noindex` is inherited from the admin layout — this is one business's
 *  private trading data and must never reach a crawler. */
export const metadata: Metadata = { title: 'Organization' };

export default async function AdminOrganizationPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <AdminOrganizationDetail organizationId={params.id} />;
}
