# Community Phase 2 — Organiser posts, engagement, moderation

Branch `feat/community-phase-2-posts` (built on `feat/community-phase-1-complete`). Not merged to main.

## Changes
- **Models** (`apps/community/models.py`): `CommunityPost`, `PostMedia`, `PostLike`, `PostComment`, `PostReport`, `CommentReport` (UUID PKs, soft delete, partial feed index, unique like/report constraints).
- **Layering**: `post_repositories.py` (only ORM), `post_services.py` (rules, cooldowns, UnitOfWork + outbox), `post_selectors.py` (allow-listed read models), `post_api.py` (thin views), `permissions.py` (`can_manage_community`, the Phase 4 seam).
- **Follow prefs**: `OrganizationFollow.notify_posts` (default true), backfilled from the existing `notify` value. `notify` (new events) and `notify_posts` are independent.
- **Notifications**: `NotificationType.COMMUNITY_POST`, email template, handler on `COMMUNITY_POST_PUBLISHED` that only enqueues 200-recipient chunks; chunk task sends with dedupe key `community_post:{post}:{user}`. Fired on FIRST publish only (never drafts, edits, re-publish).
- **Frontend**: Posts tab `/organiser/{ref}/posts`, `PostCard` (pin badge, gallery + lightbox, optimistic like with rollback, comment preview, share, report), threaded `Comments`, `ReportDialog`, organiser `PostComposer` (alt text required per photo; create draft → upload → publish, draft removed if an upload fails), post-alert switch, skeleton/empty/error/load-more states. Admin page `/admin/community-reports` + nav item.

## Migrations (separate, reversible)
- `community.0003_community_posts`, `organizations.0007_community_posts` (AddField + RunPython copy, reverse noop), `notifications.0020_community_post_type` (choices only).
- Verified: apply on a DB already holding Phase 1 data; `makemigrations --check` clean.
- **Rollback**: `migrate organizations 0006`, `migrate community 0002`, `migrate notifications 0019` (drops the new tables/column; no existing data is altered). Code rollback = revert this commit.

## API
Public: `GET /organizations/{id}/posts` (cursor, pinned on first page), `GET /community/posts/{id}`, `GET /community/posts/{id}/comments`.
Authed: `GET /organizations/{id}/posts/me`, `PUT|DELETE /community/posts/{id}/like`, `POST /community/posts/{id}/comments`, `DELETE /community/comments/{id}`, `POST …/report` (post/comment).
Organiser: `GET|POST /organizations/{id}/posts/manage`, `PATCH|DELETE /community/posts/{id}/manage`, `POST /community/posts/{id}/{publish|archive|pin|unpin}`, `POST /community/posts/{id}/media`, `DELETE /community/media/{id}`.
Admin: `GET /admin/community/{post,comment}-reports`, `POST …/{id}` with `hide|dismiss|restore`.

## Permissions
Manage = org owner or staff (server-enforced; others get 404 so ids cannot be probed). Like: any signed-in user. Comment: followers or managers. Report: signed-in, not your own post. Moderation: `IsAdminUser`, re-checked in the service, audited via `record_audit`. Organisers cannot restore moderator-hidden posts (409).

## Rate limits / limits
Post body ≤2000, comment ≤500, ≤6 photos, ≤3 pinned, ≤3 links in a post / ≤1 in a comment, 24h duplicate-body refusal, 20s post and 8s comment cooldowns (429 `slow_down` with `retry_after_seconds`), `WriteThrottle` on writes. **Cooldown and DRF throttles fail open if Redis/cache is down** (a venue must not be locked out; correctness rests on DB constraints) — tested.

## Tests
- Backend: 28 new tests in `apps/community/tests/test_posts.py` (create/edit/publish, authz, bodies, duplicates, cooldown + fail-open, pin limit, media validation/ownership/limit, public allow-list incl. hidden/draft/deleted, cursor pagination without duplicates, query budget ≤7 for a page of 8 posts, like idempotency + 8-thread concurrency, comment rules, report uniqueness, moderation hide/restore/dismiss + audit, comment moderation, notification fan-out incl. opted-out/legacy prefs, no double-notify on edit/archive/republish, chunk replay, hidden post not announced, follow-pref independence, migration backfill). Full backend suite **3872 passed, 5 skipped**.
- Frontend: new `post-card.test.tsx` (5) and `time.test.ts` (3); full vitest **1816 passed**; `tsc` and prettier clean.
- Live check against a real DB: public feed (desktop light / mobile dark, no horizontal overflow) and organiser composer; screenshots in `screenshots/phase2-posts/`.

## Observations
- Feed read: posts + media + comment window = fixed queries regardless of page size; public responses `public, s-maxage=15`; per-user state only from `private, no-store` `/posts/me`.
- Security: no emails/owner ids in public payloads (tested); comment author shown as first name only; reports never delete content.

## Known limitations
- Moderation admin page and the comment-delete UI were not exercised in a browser (covered by API tests and type-check); ESLint cannot load locally (CI runs it).
- No edit-post UI yet (API `PATCH` exists; Phase 4 dashboard owns management screens).
- Email only; no push/WhatsApp for posts.
