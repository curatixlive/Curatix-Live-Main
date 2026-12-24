'use client';

import * as React from 'react';
import { ExternalLink, Play } from 'lucide-react';
import { recordVideoPlay } from '@/lib/analytics/profile-visit';
import { safeEmbedSrc } from '@/lib/events/embed';
import { cn } from '@/lib/utils/cn';
import { RemoteImage } from '@/components/ui/remote-image';

/**
 * A showcased video: a still and a Play button first, the iframe only after
 * the press. Nothing loads from YouTube/Vimeo (no cookies, no scripts, no
 * network) until somebody asks for it, and nothing autoplays on page load.
 *
 * The iframe `src` is rebuilt by `safeEmbedSrc` — the allow-list check at the
 * point of use — never taken from the API as-is. A failed check falls back to a
 * plain link, not an embed.
 */
export function VideoPlayer({
  organizationId,
  video,
  className,
}: {
  organizationId: string;
  video: {
    id: string;
    title: string;
    embed_url: string;
    watch_url: string;
    thumbnail_url: string;
    is_vertical: boolean;
  };
  className?: string;
}) {
  const [playing, setPlaying] = React.useState(false);
  const src = safeEmbedSrc(video.embed_url);
  const ratio = video.is_vertical ? 'aspect-[9/16] max-h-[32rem] mx-auto' : 'aspect-video';

  if (!src) {
    return (
      <a
        href={video.watch_url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 text-body-sm font-semibold text-primary underline"
      >
        Watch “{video.title}” <ExternalLink className="size-4" aria-hidden />
      </a>
    );
  }

  return (
    <div className={cn('relative overflow-hidden rounded-2xl bg-ink-900', ratio, className)}>
      {playing ? (
        <iframe
          src={src}
          title={video.title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          className="absolute inset-0 size-full border-0"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            recordVideoPlay(organizationId, video.id);
            setPlaying(true);
          }}
          aria-label={`Play video: ${video.title}`}
          className="group absolute inset-0 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RemoteImage
            src={video.thumbnail_url}
            alt=""
            className="absolute inset-0 size-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
            fallback={
              <span className="absolute inset-0 bg-gradient-to-br from-primary/40 to-ink-900" />
            }
          />
          <span className="relative flex size-16 items-center justify-center rounded-full bg-white/90 text-ink-900 shadow-lg transition-transform group-hover:scale-105 motion-reduce:transition-none">
            <Play className="ml-1 size-7 fill-current" aria-hidden />
          </span>
        </button>
      )}
    </div>
  );
}
