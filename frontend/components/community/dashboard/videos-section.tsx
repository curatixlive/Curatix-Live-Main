'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  addVideo,
  deleteVideo,
  fetchManagedVideos,
  updateVideo,
  type ManagedVideo,
} from '@/lib/api/community-dashboard';
import { VIDEO_CATEGORIES } from '@/lib/api/community-showcase';
import { errorMessage } from '@/lib/api/errors';
import { useCommunityOrg } from '@/lib/community/dashboard-org';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { EmptyState, ErrorState, Panel, Skeleton } from '@/components/organizer/primitives';
import { ConfirmDialog } from './confirm-dialog';

export function VideosSection() {
  const org = useCommunityOrg();
  const client = useQueryClient();
  const [title, setTitle] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [category, setCategory] = React.useState('highlight');
  const [toDelete, setToDelete] = React.useState<ManagedVideo | null>(null);

  const list = useQuery({
    queryKey: ['community', 'manage-videos', org.id],
    queryFn: async () => (await fetchManagedVideos(org.id)).data,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['community', 'manage-videos', org.id] });
    void client.invalidateQueries({ queryKey: ['community', 'completeness', org.id] });
  };
  const add = useMutation({
    mutationFn: () =>
      addVideo(org.id, {
        title: title.trim(),
        url: url.trim(),
        description: '',
        category,
        publish: true,
      }),
    onSuccess: () => {
      setTitle('');
      setUrl('');
      refresh();
    },
  });
  const patch = useMutation({
    mutationFn: (v: { id: string; patch: Record<string, unknown> }) => updateVideo(v.id, v.patch),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteVideo(id),
    onSuccess: () => {
      setToDelete(null);
      refresh();
    },
  });

  return (
    <div className="flex flex-col gap-stack">
      <Panel
        title="Add a video"
        subtitle="Paste a YouTube or Vimeo link. Nothing is uploaded or copied."
      >
        <form
          className="grid gap-3 p-card sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() && url.trim()) add.mutate();
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="vid-title">Title</Label>
            <Input
              id="vid-title"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vid-url">Link</Label>
            <Input
              id="vid-url"
              value={url}
              inputMode="url"
              placeholder="https://www.youtube.com/watch?v=…"
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vid-cat">Type</Label>
            <select
              id="vid-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-control rounded-lg border border-border bg-background px-2 text-body-sm"
            >
              {Object.entries(VIDEO_CATEGORIES).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" loading={add.isPending} disabled={!title.trim() || !url.trim()}>
            Add video
          </Button>
          {add.isError ? (
            <p role="alert" className="text-body-sm font-medium sm:col-span-4">
              {errorMessage(add.error)}
            </p>
          ) : null}
        </form>
      </Panel>

      <Panel
        title="Your videos"
        subtitle="Up to three can be featured at the top of your Videos tab."
      >
        {list.isPending ? (
          <Skeleton className="m-card h-32" />
        ) : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState title="No videos yet" body="Add a highlight reel or a trailer above." />
        ) : (
          <ul className="divide-y divide-border">
            {list.data.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-3 p-card">
                {/* eslint-disable-next-line @next/next/no-img-element -- provider thumbnail */}
                {v.thumbnail_url ? (
                  <img src={v.thumbnail_url} alt="" className="h-14 w-24 rounded-md object-cover" />
                ) : null}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm font-semibold">{v.title}</p>
                  <p className="text-caption text-muted-foreground">
                    {VIDEO_CATEGORIES[v.category] ?? v.category} ·{' '}
                    <span className="capitalize">{v.status}</span>
                    {v.is_featured ? ' · Featured' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      patch.mutate({
                        id: v.id,
                        patch: { status: v.status === 'published' ? 'draft' : 'published' },
                      })
                    }
                  >
                    {v.status === 'published' ? 'Unpublish' : 'Publish'}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      patch.mutate({ id: v.id, patch: { is_featured: !v.is_featured } })
                    }
                  >
                    {v.is_featured ? 'Unfeature' : 'Feature'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setToDelete(v)}>
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {patch.isError ? (
          <p role="alert" className="px-card pb-card text-body-sm font-medium">
            {errorMessage(patch.error)}
          </p>
        ) : null}
      </Panel>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this video?"
        description="Posts that point at it lose the player; the posts themselves stay."
        confirmLabel="Delete video"
        pending={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </div>
  );
}
