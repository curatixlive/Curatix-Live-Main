'use client';

import * as React from 'react';
import {
  Archive,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Pin,
  Share2,
  Trash2,
} from 'lucide-react';
import { reportPost, type CommunityPost } from '@/lib/api/community-posts';
import { useAuth } from '@/lib/auth/auth-provider';
import { cn } from '@/lib/utils/cn';
import { RemoteImage } from '@/components/ui/remote-image';
import { VideoPlayer } from '@/components/community/videos/video-player';
import { Comments } from './comments';
import { ReportDialog } from './report-dialog';
import { timeAgo } from './time';

/**
 * One post, drawn as an editorial card: the organiser's words first, the
 * photographs as a restrained gallery, and the three things a reader can do —
 * like, comment, share — in one quiet row.
 *
 * LIKES ARE OPTIMISTIC. `liked`/`likeCount` flip on the press and the parent's
 * mutation puts them back (via `onLike` rejecting) if the server refuses, so a
 * heart never lies for longer than a round trip.
 */
export function PostCard({
  post,
  organiserName,
  liked,
  canManage,
  returnTo,
  shareUrl,
  onLike,
  onRequireAuth,
  onManage,
}: {
  post: CommunityPost;
  organiserName: string;
  liked: boolean;
  canManage: boolean;
  returnTo: string;
  shareUrl: string;
  onLike: (post: CommunityPost, next: boolean) => Promise<void>;
  onRequireAuth: () => void;
  onManage?: (post: CommunityPost, action: 'pin' | 'unpin' | 'archive' | 'delete') => void;
}) {
  const { user } = useAuth();
  const [commentsOpen, setCommentsOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [reporting, setReporting] = React.useState(false);
  const [commentCount, setCommentCount] = React.useState(post.comment_count);
  const [copied, setCopied] = React.useState(false);
  const [lightbox, setLightbox] = React.useState<number | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [localLiked, setLocalLiked] = React.useState(liked);
  const [localCount, setLocalCount] = React.useState(post.like_count);

  React.useEffect(() => setLocalLiked(liked), [liked]);
  React.useEffect(() => setLocalCount(post.like_count), [post.like_count]);

  async function press() {
    if (!user) return onRequireAuth();
    if (busy) return;
    const next = !localLiked;
    setBusy(true);
    setLocalLiked(next);
    setLocalCount((c) => Math.max(0, c + (next ? 1 : -1)));
    try {
      await onLike(post, next);
    } catch {
      setLocalLiked(!next); // roll back
      setLocalCount((c) => Math.max(0, c + (next ? -1 : 1)));
    } finally {
      setBusy(false);
    }
  }

  async function share() {
    const text = post.body.slice(0, 100);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: organiserName, text, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* a dismissed share sheet is not an error */
    }
  }

  const media = post.media;
  const hasDraftBadge = post.status && post.status !== 'published';

  return (
    <article
      aria-label={`Post by ${organiserName}`}
      className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-6"
    >
      <header className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-body font-semibold">{organiserName}</span>
            {post.is_pinned ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-caption font-semibold text-primary">
                <Pin className="size-3" aria-hidden /> Pinned
              </span>
            ) : null}
            {hasDraftBadge ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-caption font-semibold capitalize">
                {post.status}
              </span>
            ) : null}
          </div>
          <time
            className="text-caption text-muted-foreground"
            dateTime={post.published_at ?? post.created_at}
          >
            {timeAgo(post.published_at ?? post.created_at)}
          </time>
        </div>
        <div className="relative">
          <button
            type="button"
            aria-label="More actions"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded-full p-2 text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <MoreHorizontal className="size-5" aria-hidden />
          </button>
          {menuOpen ? (
            <div
              role="menu"
              className="absolute right-0 z-10 mt-1 flex w-44 flex-col rounded-xl border border-border bg-surface p-1 shadow-lg"
              onMouseLeave={() => setMenuOpen(false)}
            >
              {canManage && onManage ? (
                <>
                  <MenuItem
                    icon={<Pin className="size-4" />}
                    onClick={() => {
                      setMenuOpen(false);
                      onManage(post, post.is_pinned ? 'unpin' : 'pin');
                    }}
                  >
                    {post.is_pinned ? 'Unpin' : 'Pin to top'}
                  </MenuItem>
                  <MenuItem
                    icon={<Archive className="size-4" />}
                    onClick={() => {
                      setMenuOpen(false);
                      onManage(post, 'archive');
                    }}
                  >
                    Archive
                  </MenuItem>
                  <MenuItem
                    icon={<Trash2 className="size-4" />}
                    onClick={() => {
                      setMenuOpen(false);
                      onManage(post, 'delete');
                    }}
                  >
                    Delete
                  </MenuItem>
                </>
              ) : null}
              <MenuItem
                icon={<Flag className="size-4" />}
                onClick={() => {
                  setMenuOpen(false);
                  if (!user) return onRequireAuth();
                  setReporting(true);
                }}
              >
                Report
              </MenuItem>
            </div>
          ) : null}
        </div>
      </header>

      <p className="whitespace-pre-wrap break-words text-body leading-relaxed">{post.body}</p>

      {post.video ? <VideoPlayer organizationId={post.organization_id} video={post.video} /> : null}

      {media.length > 0 ? (
        <ul
          className={cn(
            'grid gap-2 overflow-hidden rounded-xl',
            media.length === 1 ? 'grid-cols-1' : 'grid-cols-2',
          )}
        >
          {media.map((m, i) => (
            <li
              key={m.id}
              className={cn(
                'relative overflow-hidden bg-muted',
                media.length === 1 ? 'aspect-[16/10]' : 'aspect-square',
                media.length === 3 && i === 0 && 'col-span-2 aspect-[16/9]',
              )}
            >
              <button
                type="button"
                className="block size-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`Open photo: ${m.alt_text}`}
                onClick={() => setLightbox(i)}
              >
                <RemoteImage
                  src={m.thumbnail_url}
                  alt={m.alt_text}
                  className="size-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {lightbox !== null ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo"
          className="fixed inset-0 z-modal flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightbox(null)}
          onKeyDown={(e) => e.key === 'Escape' && setLightbox(null)}
        >
          <button
            type="button"
            autoFocus
            aria-label="Close photo"
            className="absolute right-4 top-4 rounded-full bg-white/10 px-3 py-1.5 text-body-sm text-white"
            onClick={() => setLightbox(null)}
          >
            Close
          </button>
          <RemoteImage
            src={media[lightbox]?.url}
            alt={media[lightbox]?.alt_text ?? ''}
            className="max-h-full max-w-full rounded-lg object-contain"
          />
        </div>
      ) : null}

      <div className="flex items-center gap-1 border-t border-border pt-3 text-body-sm">
        <button
          type="button"
          onClick={press}
          aria-pressed={localLiked}
          aria-label={localLiked ? 'Unlike this post' : 'Like this post'}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full px-3 py-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            localLiked ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          <Heart className={cn('size-5', localLiked && 'fill-current')} aria-hidden />
          <span className="tabular-nums">{localCount}</span>
        </button>
        <button
          type="button"
          onClick={() => setCommentsOpen((o) => !o)}
          aria-expanded={commentsOpen}
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MessageCircle className="size-5" aria-hidden />
          <span className="tabular-nums">{commentCount}</span>
          <span className="sr-only">comments</span>
        </button>
        <button
          type="button"
          onClick={share}
          className="ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-muted-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Share2 className="size-5" aria-hidden />
          <span>{copied ? 'Link copied' : 'Share'}</span>
        </button>
      </div>

      {!commentsOpen && post.comment_preview.length > 0 ? (
        <ul className="flex flex-col gap-1.5 text-body-sm">
          {post.comment_preview.map((c) => (
            <li key={c.id} className="line-clamp-2">
              <span className="font-semibold">{c.author}</span>{' '}
              <span className="text-muted-foreground">{c.body}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {commentsOpen ? (
        <Comments
          post={post}
          canModerate={canManage}
          returnTo={returnTo}
          onCount={(d) => setCommentCount((c) => Math.max(0, c + d))}
        />
      ) : null}

      <ReportDialog
        open={reporting}
        onOpenChange={setReporting}
        what="post"
        submit={(reason, description) => reportPost(post.id, reason, description)}
      />
    </article>
  );
}

function MenuItem({
  icon,
  children,
  onClick,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-body-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span aria-hidden>{icon}</span>
      {children}
    </button>
  );
}
