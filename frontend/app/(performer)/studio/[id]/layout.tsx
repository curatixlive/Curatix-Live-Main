import * as React from 'react';
import { StudioShell } from '@/components/performer/studio-shell';

/**
 * The act-scoped frame.
 *
 * A layout rather than a per-page wrapper, so switching sections keeps the
 * nav, the act switcher and the lead count mounted — and their queries warm.
 */
export default async function ActLayout(props: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const params = await props.params;

  const { children } = props;

  return <StudioShell performerId={params.id}>{children}</StudioShell>;
}
