# Community Phase 1a: migration verification and rollback

Migrations: `organizations.0005_organization_profile_fields` (adds 7 blank/nullable columns),
`organizations.0006_backfill_organization_slug` (fills only `slug`), `community.0002_organizerprofileday` (new table).

## Verification (scratch UTF-8 Postgres database on this machine; no remote database touched)
Seeded at organizations 0004 / community 0001: 30 organisations (hyphenated names, unicode-only, empty,
195-char, accented), 30 follows, 10 forum posts.

| Check | Before | After forward migrate | After rollback to org 0004 / community 0001 |
|---|---|---|---|
| organisations / follows / forum posts | 30 / 30 / 10 | 30 / 30 / 10 | 30 / 30 / 10 |
| md5 of all 14 pre-existing organisation columns | 3a75f9e4...cd23a0 | identical | identical |

- Slugs: 28 filled, 2 blank (the unicode-only and the empty name, which is valid: URL is the bare uuid). Longest slug 79 chars. `Café Déjà Vu` -> `cafe-deja-vu`.
- Backfill run twice more: slug checksum unchanged (idempotent). `updated_at` untouched (checksum above includes it).
- `manage.py verify_organiser_urls`: 30 checked, 0 problems.
- Reverse migrations ran cleanly; the `slug` column and `community_organizer_profile_day` table are gone.

## Rollback
1. `python manage.py migrate community 0001`
2. `python manage.py migrate organizations 0004`
(Reverse of 0006 blanks `slug`; reverse of 0005 drops the 7 new columns; 0002 drops the counter table.
The only data lost is data written to the new columns/table after the migration.) Deploy the previous
frontend/backend image first or together: old code does not read the new columns.

## Full backend suite
3827 passed, 6 failed, all environmental on this machine (not caused by this change):
- `core/tests/test_redis_adapter.py` x5: needs a real Redis server (none running here).
- `apps/events/tests/test_services.py::test_a_title_with_no_ascii_leaves_the_slug_empty`: the local test
  cluster is SQL_ASCII, so a Devanagari title cannot be stored; passes on a UTF-8 database.
