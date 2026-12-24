'use client';

import * as React from 'react';
import { useMutation } from '@tanstack/react-query';
import { ImagePlus, X } from 'lucide-react';
import {
  POST_BODY_MAX,
  POST_MEDIA_MAX,
  createPost,
  deletePost,
  postAction,
  uploadPostImage,
  type CommunityPost,
} from '@/lib/api/community-posts';
import { errorMessage } from '@/lib/api/errors';
import { Button } from '@/components/ui/button';

type Pending = { file: File; alt: string; preview: string };

/**
 * The organiser's composer. Photos are chosen WITH alt text (the server refuses
 * a file without it, and text written while looking at the picture is real alt
 * text where a field appended later is "image1").
 *
 * Order of operations: create the post as a DRAFT, upload each photo, THEN
 * publish. Publishing first would announce a post to every follower before its
 * pictures arrived, and a failed upload would leave a live post missing them.
 * If anything fails the draft is kept and the error says so.
 */
export function PostComposer({
  organizationId,
  onPublished,
}: {
  organizationId: string;
  onPublished: (post: CommunityPost) => void;
}) {
  const [body, setBody] = React.useState('');
  const [files, setFiles] = React.useState<Pending[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => () => files.forEach((f) => URL.revokeObjectURL(f.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = useMutation({
    mutationFn: async (publish: boolean) => {
      const draft = await createPost(organizationId, body.trim(), false);
      try {
        for (const f of files) await uploadPostImage(draft.id, f.file, f.alt.trim());
        return publish ? await postAction(draft.id, 'publish') : draft;
      } catch (e) {
        await deletePost(draft.id).catch(() => undefined); // do not leave half a post
        throw e;
      }
    },
    onSuccess: (post) => {
      files.forEach((f) => URL.revokeObjectURL(f.preview));
      setBody('');
      setFiles([]);
      setError(null);
      onPublished(post);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const missingAlt = files.some((f) => !f.alt.trim());
  const canSend = body.trim().length > 0 && !missingAlt && !submit.isPending;

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5 shadow-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) submit.mutate(true);
      }}
    >
      <label htmlFor="post-body" className="text-body-sm font-semibold">
        Share an update with your followers
      </label>
      <textarea
        id="post-body"
        rows={3}
        maxLength={POST_BODY_MAX}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Announce a lineup, thank your crowd, share what is next"
        className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {files.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {files.map((f, i) => (
            <li key={f.preview} className="flex gap-3 rounded-xl border border-border p-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              <img src={f.preview} alt="" className="size-16 shrink-0 rounded-lg object-cover" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <label className="text-caption font-semibold" htmlFor={`alt-${i}`}>
                  Describe this photo
                </label>
                <input
                  id={`alt-${i}`}
                  value={f.alt}
                  maxLength={200}
                  onChange={(e) =>
                    setFiles((all) =>
                      all.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)),
                    )
                  }
                  className="rounded-md border border-input bg-background px-2 py-1 text-body-sm"
                />
              </div>
              <button
                type="button"
                aria-label="Remove photo"
                className="self-start rounded-full p-1 hover:bg-muted"
                onClick={() => {
                  URL.revokeObjectURL(f.preview);
                  setFiles((all) => all.filter((_, j) => j !== i));
                }}
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p role="alert" className="text-body-sm font-medium text-foreground">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []).slice(0, POST_MEDIA_MAX - files.length);
            setFiles((all) => [
              ...all,
              ...picked.map((file) => ({ file, alt: '', preview: URL.createObjectURL(file) })),
            ]);
            e.target.value = '';
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="sm"
          leftIcon={<ImagePlus className="size-4" aria-hidden />}
          disabled={files.length >= POST_MEDIA_MAX}
          onClick={() => fileInput.current?.click()}
        >
          Add photos
        </Button>
        <span className="text-caption tabular-nums text-muted-foreground">
          {body.length}/{POST_BODY_MAX}
        </span>
        {missingAlt ? (
          <span className="text-caption text-muted-foreground">
            Every photo needs a description.
          </span>
        ) : null}
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!canSend}
            onClick={() => submit.mutate(false)}
          >
            Save draft
          </Button>
          <Button type="submit" size="sm" disabled={!canSend} loading={submit.isPending}>
            Publish
          </Button>
        </div>
      </div>
    </form>
  );
}
