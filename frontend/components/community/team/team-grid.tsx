import type { TeamMember } from '@/lib/api/community-showcase';
import { RemoteImage } from '@/components/ui/remote-image';

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** The Team tab. Only approved members ever reach this component. */
export function TeamGrid({ members }: { members: TeamMember[] }) {
  return (
    <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {members.map((m) => (
        <li
          key={m.id}
          className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <div className="flex items-center gap-4">
            <div className="size-16 shrink-0 overflow-hidden rounded-full bg-muted">
              <RemoteImage
                src={m.photo_url}
                alt={m.photo_alt}
                className="size-full object-cover"
                fallback={
                  <span
                    aria-hidden
                    className="flex size-full items-center justify-center text-h4 font-bold text-muted-foreground"
                  >
                    {initials(m.name)}
                  </span>
                }
              />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-body font-semibold">{m.name}</h3>
              <p className="truncate text-body-sm text-muted-foreground">{m.role}</p>
            </div>
          </div>
          {m.bio ? <p className="text-body-sm leading-relaxed">{m.bio}</p> : null}
        </li>
      ))}
    </ul>
  );
}
