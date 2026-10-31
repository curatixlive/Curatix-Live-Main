import * as React from 'react';
import { RequestsNote } from '@/components/performer/requests-note';

export const metadata = { title: 'Requests' };

export default function RequestsPage({ params }: { params: { id: string } }) {
  return <RequestsNote performerId={params.id} />;
}
