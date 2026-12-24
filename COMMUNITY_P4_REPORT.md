# Community Phase 4 — the organiser's community dashboard

Branch `feat/community-phase-4-organiser-dashboard` (on top of Phase 3). Not merged to main.

## Changes
- **Dashboard** at `/dashboard/community`: Profile (the existing editor + live preview, plus a **Profile strength** checklist), Posts, Videos, Events, Team, Reviews, Analytics and (owner only) Access. Each section is its own route, so it is linkable and survives reload.
- **Profile strength** is `done / total` over ten real facts (logo, banner, tagline, about, city, category, a link, a published post, a published video, an approved team member). Drafts and pending team members do not count. Each missing item links to where it is fixed.
- **Posts / Videos / Team / Reviews** reuse the Phase 2–3 services and endpoints (one write path); the screens add status filters, publish/archive/pin, feature/unpublish, photo upload with required alt text, reply/report on reviews. Destructive actions (delete post/video, remove member, revoke access) go through a confirmation whose **safe button is primary and focused**.
- **Featured events**: `FeaturedEvent` pins up to 3 of the organiser's own upcoming, public events (reuses `events.Event`; nothing copied). Pinned events lead `upcoming_events` on the public page (`featured_event_ids` added to the payload); the cache is busted after commit. An event that stops being public drops off by itself.
- **Analytics** (`GET /organizations/{id}/community/analytics?days=7|30|90`): *exact* counts (followers, new followers, posts, likes, comments, reviews) and *estimated* visits/video plays from `OrganizerProfileDay`. **Null is not zero**: with nothing recorded, visits/plays are `null` ("unavailable"), the series is empty and the screen says so. The series starts at the first recorded day ("Recorded since …"), is dense after it, and days before it are omitted, never zero-filled. Post views are named as not measured.
- **Delegation**: `CommunityManager` (separate from `events.OrganizationCrew`). The owner grants by account email and can revoke at once; grants are kept (revoked_at) as the record and audited (`community.manager_granted/revoked`). `can_manage_community` = owner, staff or an active grant; `can_delegate` (grant/revoke/list) = owner/staff only, so a manager cannot add managers. Posts carry `author_role` (`organiser`|`manager`) beside the first-name `author`, in the public feed and the dashboard; review replies store the real author.
- **No money**: a manager's grant opens only what `can_manage_community` gates (posts, videos, team, review replies/reports, pinned events, analytics, completeness). Payments, payouts, refunds, bookings, organisation settings/profile fields and the manager list stay owner-only; a test asserts the money reads return nothing for a manager.
- The dashboard shell now admits a community manager (like a co-host) so the page opens for someone who owns no organisation; a `?org=` picker handles a delegate of several pages.

## API (all private, `no-store`)
`GET …/community/analytics`, `GET …/community/completeness`, `GET|POST …/community/managers`, `DELETE /community/managers/{id}`, `GET|PUT …/community/featured-events`, `GET /community/managed-organizations`.

## Migration / rollback
`0005_community_phase4` adds `CommunityManager` and `FeaturedEvent` (two new tables, nothing altered). Rollback: `python manage.py migrate community 0004`, then revert the commit. Applied cleanly over Phase 1-3 data.

## Tests
- Backend: `test_dashboard.py`, 18 tests (grant→post with attribution, audit, immediate revoke, manager cannot grant/revoke/list, scope to one organisation, no money reach, managed-orgs list, pin ordering + cache, pin rules (max 3, own, public, upcoming, de-dupe, delegate pin then revoked), pinned event going private, null-vs-zero analytics, series start/density, range clamping, privacy, query budget, completeness from real rows, drafts not counted). Full backend **3908 passed, 5 skipped**; ruff clean; no pending migrations.
- Frontend: 9 new (null shown as dash with reason, tracking start/omitted days copy, range request, progress bar + links, owner-only access screen, grant + confirm-before-revoke, 3-pin limit, ordered set sent, confirm dialog). Full vitest **1833 passed**; tsc + prettier clean; `next build` passes.
- Live (QA stack, owner + delegate accounts): all eight screens; delegate created a post that reads "By Maya (community manager)"; the delegate sees no Access tab; mobile dark analytics has no overflow. Screenshots: `screenshots/phase4/`.

## Observations / limitations (not hidden)
- A pure delegate still sees the organiser sidebar (Bookings, Payouts…). Those pages show nothing or refuse server-side; hiding them for delegates is a follow-up.
- Delegates cannot edit the organisation's own fields (name, logo, banner, about, links) — owner only, by design. Revisit if owners want that delegated.
- Only the next 12 upcoming events are pinnable (the public page's window).
- Analytics: visits/plays are browser-reported estimates; no history exists before the first recorded day; post views are not measured. There is no per-post or per-video breakdown.
- Delegates are added by account email (an owner can learn whether an email has an account — owner-only, throttled).
- Public/community payload still has a 60s cache; pinned-event changes bust it, other changes may take up to a minute.
- ESLint cannot load locally; CI runs it.
