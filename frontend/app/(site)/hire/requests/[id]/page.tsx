import type { Metadata } from 'next';
import { Container } from '@/components/shell/container';
import { RequestDetail } from '@/components/hire/request-detail';

export const metadata: Metadata = {
  title: 'Your brief',
  // Per-customer and not public. Never indexed.
  robots: { index: false, follow: false },
};

export default async function RequestPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <Container className="py-8 lg:py-14">
      <RequestDetail requestId={params.id} />
    </Container>
  );
}
