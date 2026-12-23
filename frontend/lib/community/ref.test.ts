import { describe, expect, it } from 'vitest';
import { organiserPath, organiserRef, parseOrganiserRef } from './ref';

const ID = '3f1d9c22-0000-4000-8000-000000000001';

describe('organiser ref', () => {
  it('parses a plain slug', () => {
    expect(parseOrganiserRef(`groove-collective-${ID}`)).toBe(ID);
  });
  it('parses names with many hyphens', () => {
    expect(parseOrganiserRef(`a-b-c-d-e-f-g-${ID}`)).toBe(ID);
    expect(parseOrganiserRef(`rock-roll-night-1234-${ID}`)).toBe(ID);
  });
  it('parses an empty slug (bare uuid), e.g. an all-unicode name', () => {
    expect(parseOrganiserRef(ID)).toBe(ID);
  });
  it('parses a name that is itself a uuid by taking the trailing one', () => {
    expect(parseOrganiserRef(`${ID}-${ID}`)).toBe(ID);
  });
  it('is case-insensitive and returns lower case', () => {
    expect(parseOrganiserRef(`x-${ID.toUpperCase()}`)).toBe(ID);
  });
  it('refuses anything that is not a ref', () => {
    for (const bad of ['', 'nope', `slug${ID}`, `${ID}x`, `x-${ID.slice(0, -1)}`]) {
      expect(parseOrganiserRef(bad)).toBeNull();
    }
    expect(parseOrganiserRef(null)).toBeNull();
    expect(parseOrganiserRef(undefined)).toBeNull();
  });
  it('an old slug still resolves to the same id after a rename', () => {
    expect(parseOrganiserRef(`old-name-${ID}`)).toBe(parseOrganiserRef(`new-name-${ID}`));
  });
  it('builds refs and paths, round-tripping', () => {
    expect(organiserRef({ id: ID, slug: 'groove' })).toBe(`groove-${ID}`);
    expect(organiserRef({ id: ID, slug: '' })).toBe(ID);
    expect(organiserRef({ id: ID })).toBe(ID);
    expect(parseOrganiserRef(organiserPath({ id: ID, slug: 'a-b' }).split('/').pop())).toBe(ID);
  });
});
