'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { updateOrganizationProfile } from '@/lib/api/organizations';
import { useScope } from '@/lib/identity/scope';

/**
 * The organisation's display name — what buyers see on event pages and what
 * the account menu shows. Separate from the PERSON's name (the profile editor
 * below it). The server owns validation (1–200 characters); an empty name is
 * refused here first so the button never sends one.
 */
export function OrganizationName() {
  const { active, organizations } = useScope();
  const queryClient = useQueryClient();
  const organization =
    active.kind === 'organization'
      ? active.organization
      : organizations.find((org) => org.verified_level === 'verified');

  const [value, setValue] = React.useState('');
  const [state, setState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle');

  React.useEffect(() => {
    if (organization) setValue(organization.name);
  }, [organization]);

  if (!organization) return null;
  const trimmed = value.trim();
  const dirty = trimmed !== organization.name;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!organization || !trimmed || !dirty) return;
    setState('saving');
    try {
      await updateOrganizationProfile(organization.id, { name: trimmed });
      await queryClient.invalidateQueries({ queryKey: ['identity', 'organizations'] });
      setState('saved');
    } catch {
      setState('error');
    }
  }

  return (
    <form
      onSubmit={save}
      className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-card shadow-sm"
    >
      <label htmlFor="organization-name" className="text-body font-semibold text-foreground">
        Organiser name
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id="organization-name"
          value={value}
          maxLength={200}
          onChange={(event) => {
            setValue(event.target.value);
            setState('idle');
          }}
        />
        <Button type="submit" disabled={!trimmed || !dirty || state === 'saving'}>
          {state === 'saving' ? 'Saving…' : 'Save name'}
        </Button>
      </div>
      <p role="status" className="min-h-5 text-caption text-muted-foreground">
        {state === 'saved'
          ? 'Saved. Buyers now see the new name.'
          : state === 'error'
            ? 'Could not save the name. Try again.'
            : 'Shown to buyers on your events and community page.'}
      </p>
    </form>
  );
}
