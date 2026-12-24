'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addTeamMember,
  deleteTeamMember,
  fetchManagedTeam,
  uploadTeamPhoto,
  type ManagedTeamMember,
} from '@/lib/api/community-dashboard';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';
import { ConfirmDialog } from './confirm-dialog';

const STATUS_COPY: Record<ManagedTeamMember['status'], string> = {
  pending: 'Waiting for approval — not public yet',
  approved: 'Public',
  rejected: 'Not approved',
};

export function TeamSection() {
  const org = useCommunityOrg();
  const client = useQueryClient();
  const [name, setName] = React.useState('');
  const [role, setRole] = React.useState('');
  const [bio, setBio] = React.useState('');
  const [toDelete, setToDelete] = React.useState<ManagedTeamMember | null>(null);
  const list = useQuery({
    queryKey: ['community', 'manage-team', org.id],
    queryFn: async () => (await fetchManagedTeam(org.id)).data,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['community', 'manage-team', org.id] });
    void client.invalidateQueries({ queryKey: ['community', 'completeness', org.id] });
  };
  const add = useMutation({
    mutationFn: () =>
      addTeamMember(org.id, { name: name.trim(), role: role.trim(), bio: bio.trim() }),
    onSuccess: () => {
      setName('');
      setRole('');
      setBio('');
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTeamMember(id),
    onSuccess: () => {
      setToDelete(null);
      refresh();
    },
  });
  const photo = useMutation({
    mutationFn: (v: { id: string; file: File; alt: string }) =>
      uploadTeamPhoto(v.id, v.file, v.alt),
    onSuccess: refresh,
  });

  return (
    <div className="flex flex-col gap-stack">
      <Panel
        title="Add a team member"
        subtitle="New people and every later edit are checked by the platform before they show on your page."
      >
        <form
          className="grid gap-3 p-card sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && role.trim()) add.mutate();
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="tm-name">Name</Label>
            <Input
              id="tm-name"
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="tm-role">Role</Label>
            <Input
              id="tm-role"
              value={role}
              maxLength={100}
              onChange={(e) => setRole(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1 sm:col-span-2">
            <Label htmlFor="tm-bio">Short bio (optional)</Label>
            <textarea
              id="tm-bio"
              rows={3}
              maxLength={400}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full rounded-lg border border-border bg-background p-3 text-body-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" loading={add.isPending} disabled={!name.trim() || !role.trim()}>
              Add member
            </Button>
            {add.isError ? (
              <p role="alert" className="mt-2 text-body-sm font-medium">
                {errorMessage(add.error)}
              </p>
            ) : null}
          </div>
        </form>
      </Panel>

      <Panel title="Your team">
        {list.isPending ? (
          <Skeleton className="m-card h-32" />
        ) : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState title="No team members yet" body="Add the people behind your events." />
        ) : (
          <ul className="divide-y divide-border">
            {list.data.map((m) => (
              <TeamRow
                key={m.id}
                m={m}
                onPhoto={(file, alt) => photo.mutate({ id: m.id, file, alt })}
                uploading={photo.isPending}
                onDelete={() => setToDelete(m)}
              />
            ))}
          </ul>
        )}
        {photo.isError ? (
          <p role="alert" className="px-card pb-card text-body-sm font-medium">
            {errorMessage(photo.error)}
          </p>
        ) : null}
      </Panel>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Remove ${toDelete?.name ?? 'this person'}?`}
        description="They disappear from your public Team tab straight away."
        confirmLabel="Remove"
        pending={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}

function TeamRow({
  m,
  onPhoto,
  uploading,
  onDelete,
}: {
  m: ManagedTeamMember;
  onPhoto: (file: File, alt: string) => void;
  uploading: boolean;
  onDelete: () => void;
}) {
  const [file, setFile] = React.useState<File | null>(null);
  const [alt, setAlt] = React.useState('');
  return (
    <li className="flex flex-col gap-2 p-card">
      <div className="flex flex-wrap items-center gap-3">
        {m.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- storage host is configurable
          <img src={m.photo_url} alt={m.photo_alt} className="size-12 rounded-full object-cover" />
        ) : (
          <span
            aria-hidden
            className="flex size-12 items-center justify-center rounded-full bg-muted text-caption"
          >
            {m.name.slice(0, 1)}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-sm font-semibold">
            {m.name} <span className="font-normal text-muted-foreground">· {m.role}</span>
          </p>
          <p className="text-caption text-muted-foreground">{STATUS_COPY[m.status]}</p>
          {m.status === 'rejected' && m.rejection_reason ? (
            <p className="text-caption">Reason: {m.rejection_reason}</p>
          ) : null}
        </div>
        <Button size="sm" variant="ghost" onClick={onDelete}>
          Remove
        </Button>
      </div>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (file && alt.trim()) {
            onPhoto(file, alt.trim());
            setFile(null);
            setAlt('');
          }
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor={`ph-${m.id}`} className="text-caption">
            {m.photo_url ? 'Replace photo' : 'Add photo'}
          </Label>
          <input
            id={`ph-${m.id}`}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-caption"
          />
        </div>
        <div className="flex min-w-48 flex-1 flex-col gap-1">
          <Label htmlFor={`alt-${m.id}`} className="text-caption">
            Describe the photo (required)
          </Label>
          <Input
            id={`alt-${m.id}`}
            value={alt}
            maxLength={200}
            onChange={(e) => setAlt(e.target.value)}
          />
        </div>
        <Button
          size="sm"
          variant="outline"
          type="submit"
          loading={uploading}
          disabled={!file || !alt.trim()}
        >
          Upload
        </Button>
      </form>
    </li>
  );
}
