import { describe, expect, it } from 'vitest';
import { isLegacyOrganiserId, organiserCanonicalPath } from './redirect';

const ID = '5ede3223-0e46-4ed5-8fc5-f99e523a9073';
const org = { id: ID, slug: 'qa-live-co' };

describe('organiserCanonicalPath', () => {
  it('sends the legacy path to the canonical one, keeping the tab', () => {
    expect(organiserCanonicalPath(`/organizers/${ID}`, org)).toBe(`/organiser/qa-live-co-${ID}`);
    expect(organiserCanonicalPath(`/organizers/${ID}/events`, org)).toBe(
      `/organiser/qa-live-co-${ID}/events`,
    );
    expect(organiserCanonicalPath(`/organizers/${ID}/ratings`, org)).toBe(
      `/organiser/qa-live-co-${ID}/reviews`,
    );
  });
  it('sends a stale slug and a bare uuid to the current slug', () => {
    expect(organiserCanonicalPath(`/organiser/old-name-${ID}`, org)).toBe(
      `/organiser/qa-live-co-${ID}`,
    );
    expect(organiserCanonicalPath(`/organiser/${ID}/about`, org)).toBe(
      `/organiser/qa-live-co-${ID}/about`,
    );
  });
  it('leaves the canonical URL alone (200, no loop)', () => {
    expect(organiserCanonicalPath(`/organiser/qa-live-co-${ID}`, org)).toBeNull();
    expect(organiserCanonicalPath(`/organiser/qa-live-co-${ID}/forum`, org)).toBeNull();
  });
  it('treats the bare uuid as canonical when there is no slug', () => {
    expect(organiserCanonicalPath(`/organiser/${ID}`, { id: ID, slug: '' })).toBeNull();
    expect(organiserCanonicalPath(`/organizers/${ID}`, { id: ID, slug: '' })).toBe(
      `/organiser/${ID}`,
    );
  });
  it('handles multi-hyphen and unicode slugs', () => {
    const u = { id: ID, slug: 'a-b-c-d' };
    expect(organiserCanonicalPath(`/organiser/a-b-c-d-${ID}`, u)).toBeNull();
    expect(organiserCanonicalPath(`/organiser/x-${ID}`, u)).toBe(`/organiser/a-b-c-d-${ID}`);
  });
  it('ignores a segment that is not an organiser ref', () => {
    expect(organiserCanonicalPath('/organiser/nope', org)).toBeNull();
  });
});

describe('isLegacyOrganiserId', () => {
  it('accepts exactly a uuid', () => {
    expect(isLegacyOrganiserId(ID)).toBe(true);
    expect(isLegacyOrganiserId(`x-${ID}`)).toBe(false);
    expect(isLegacyOrganiserId(undefined)).toBe(false);
  });
});
