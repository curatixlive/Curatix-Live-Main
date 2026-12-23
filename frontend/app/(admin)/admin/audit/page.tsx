import type { Metadata } from 'next';
import { AuditLog } from '@/components/admin/audit-log';

export const metadata: Metadata = { title: 'Audit log' };

export default function AdminAuditLogPage() {
  return (
    <>
      <h1 className="sr-only">Audit log</h1>
      <AuditLog />
    </>
  );
}
