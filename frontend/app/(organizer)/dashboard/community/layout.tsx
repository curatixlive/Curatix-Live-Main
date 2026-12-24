import * as React from 'react';
import { CommunityHub } from '@/components/community/dashboard/hub';

export default function CommunityDashboardLayout({ children }: { children: React.ReactNode }) {
  return <CommunityHub>{children}</CommunityHub>;
}
