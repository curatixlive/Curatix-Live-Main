# Community Phase 3 — Videos, review responses & reports, team

Branch `feat/community-phase-3-media-reviews-team` (on top of Phase 2). Not merged to main.

## Changes
- **Models** (`community.0004_community_phase3`, one reversible migration): `OrganizerVideo`, `ReviewResponse` (one-to-one with a review), `ReviewReport` (unique per review+reporter), `OrganizerTeamMember`, and `CommunityPost.video` (nullable FK).
- **Videos**: YouTube/Vimeo only, parsed by the existing `core/video_embeds.py`; the stored embed URL is ours, the pasted link is never kept. Category, optional link to the organiser's OWN event, featured (max 3, published only), position/reorder, draft/published, soft delete, 60-video cap, duplicate video refused. Video posts REFERENCE the video (no copied URL); a withdrawn/unpublished video disappears from the post, the post stays.
- **Video-play analytics**: the Phase 1 beacon gained `kind: visit|video_play`. Same dedupe (per-beacon cache key, kind-suffixed), same privacy (nothing personal), same bot screen/throttle/fail-open, counted into `OrganizerProfileDay.video_plays`. Sent only from the Play button press.
- **Review responses**: one official reply per review, authored by the real user, editable/removable (audited), shown beneath the review as "Response from the organiser"; the review is never altered. Organisers cannot remove or edit a review.
- **Review reports**: only the reviewed organiser (or staff) may report (anti-brigading), reasons validated, duplicates return `already_reported`, admin queue with Hide (via the reviews service so `Event.rating_sum/count` stay correct) or Dismiss, audited.
- **Team**: `OrganizerTeamMember` is separate from `events.CrewMember` (tested). Photo + required alt text (crew-portrait spec). Public only when **approved by a platform moderator**; any edit to name/role/bio/photo sends an approved member back to pending; rejection needs a reason shown to the organiser.
- **Frontend**: Videos tab (thumbnail first, iframe only after press, sandboxed, `safeEmbedSrc` allow-list re-check, link-out fallback), Team tab, review replies rendered on Reviews, manager-only Respond/Edit/Remove/Report controls (`ReviewActions`, absent for everyone else), video on post cards, admin tabs for Reviews and Team in `/admin/community-reports`. Videos/Team tabs appear only when there is content.

## API
Public: `GET /organizations/{id}/videos`, `GET /organizations/{id}/community-team`.
Organiser: `GET|POST /organizations/{id}/videos/manage`, `PUT …/videos/order`, `PATCH|DELETE /community/videos/{id}`, `GET|POST /organizations/{id}/community-team/manage`, `PUT …/community-team/order`, `PATCH|DELETE /community/team/{id}`, `POST /community/team/{id}/photo`, `PUT|DELETE /community/reviews/{id}/response`, `POST /community/reviews/{id}/report`, `POST /organizations/{id}/posts/manage` now accepts `video_id`.
Admin: `GET /admin/community/team`, `POST /admin/community/team/{id}`, `GET /admin/community/review-reports`, `POST …/{id}` (hide|dismiss).
(The team route is `community-team` because `organizations/{id}/team` already belongs to the co-host module.)

## Permissions
Manage = owner or staff (404 for everyone else on row-level routes, so ids cannot be probed). Team approval and review-report resolution: `IsAdminUser` and re-checked in the service.

## Migration / rollback
`python manage.py migrate community 0003` drops the four tables and the post.video column; nothing from Phases 1-2 is altered. Applied cleanly on a database already holding Phase 1-2 data. Code rollback = revert the commit.

## Tests
- Backend: 18 new in `apps/community/tests/test_showcase.py` (URL validation incl. javascript:/foreign hosts, embed built server-side, public allow-list, ownership, feature limit, event-ownership, reorder, video-post reference + withdrawal, play beacon dedupe/kind separation/bots, reply once/edit/remove with review untouched, report authz + uniqueness, admin hide with counters + audit, dismiss, team approval flow, re-review on edit, rejection reason, photo alt/validation/ownership, separation from CrewMember, public query budget ≤4). Full backend **3890 passed, 5 skipped**.
- Frontend: video-player (4), team-grid (1), review-actions (3); full vitest **1824 passed**; tsc + prettier clean.
- Live: Videos tab (featured + grid; 0 iframes before Play, 1 after), Team (desktop + mobile dark, no overflow), Reviews with response, play beacon 204. Screenshots in `screenshots/phase3/`.

## Observations / limitations
- Public pages are ISR (60s) and the community payload caches 60s: a new reply or approval can take up to a minute to appear.
- Vimeo videos have no thumbnail (would need an oEmbed call on a write path); a neutral poster is drawn. Vertical Vimeo renders 16:9 (documented in `video_embeds.py`).
- Management screens for videos/team are API-complete; their dashboard UI is Phase 4 by spec. ESLint cannot load locally; CI runs it.
