import * as React from 'react';
import { UsersConsole } from '@/components/admin/users';

export default function Page() {
  return (
    <>
      <h1 className="sr-only">Users</h1>
      <React.Suspense fallback={null}>
        <UsersConsole />
      </React.Suspense>
    </>
  );
}
