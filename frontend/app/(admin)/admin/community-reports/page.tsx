import * as React from 'react';
import { CommunityReportQueue } from '@/components/admin/community-reports';

export default function Page() {
  return (
    <React.Suspense fallback={null}>
      <CommunityReportQueue />
    </React.Suspense>
  );
}
