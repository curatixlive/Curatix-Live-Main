import Link from 'next/link';
import { VIDEO_CATEGORIES, type ShowcaseVideo } from '@/lib/api/community-showcase';
import { eventPath } from '@/lib/events/ref';
import { VideoPlayer } from './video-player';

/** The Videos tab. Featured videos get the large cells; the rest follow. */
export function VideosGrid({
  organizationId,
  videos,
}: {
  organizationId: string;
  videos: ShowcaseVideo[];
}) {
  return (
    <ul className="grid gap-6 sm:grid-cols-2">
      {videos.map((v) => (
        <li
          key={v.id}
          className={v.is_featured ? 'flex flex-col gap-3 sm:col-span-2' : 'flex flex-col gap-3'}
        >
          <VideoPlayer organizationId={organizationId} video={v} />
          <div className="flex flex-col gap-1 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-body font-semibold">{v.title}</h3>
              {v.is_featured ? (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-caption font-semibold text-primary">
                  Featured
                </span>
              ) : null}
              <span className="rounded-full bg-muted px-2 py-0.5 text-caption text-muted-foreground">
                {VIDEO_CATEGORIES[v.category] ?? v.category}
              </span>
            </div>
            {v.description ? (
              <p className="text-body-sm text-muted-foreground">{v.description}</p>
            ) : null}
            {v.event ? (
              <Link
                href={eventPath({ id: v.event.id, slug: v.event.slug })}
                className="text-body-sm font-semibold text-primary hover:underline"
              >
                From {v.event.title}
              </Link>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
