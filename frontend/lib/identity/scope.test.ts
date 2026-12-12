import { describe, expect, it } from 'vitest';
import { resolveScope, type Organization } from './scope';

const org = (id: string, level: Organization['verified_level'] = 'verified'): Organization => ({
  id,
  name: id,
  logo_url: '',
  verified_level: level,
  payout_account_linked: false,
  created_at: '2026-01-01T00:00:00Z',
});

describe('resolveScope', () => {
  const a = org('a');
  const b = org('b');

  it('lands an approved organizer in their first organisation, never a merged view', () => {
    expect(resolveScope(null, [a, b])).toEqual({ kind: 'organization', organization: a });
  });

  it('honours a stored organisation that still resolves', () => {
    expect(resolveScope('b', [a, b])).toEqual({ kind: 'organization', organization: b });
  });

  it('falls back to the first organisation when the stored one is gone', () => {
    expect(resolveScope('gone', [a, b])).toEqual({ kind: 'organization', organization: a });
  });

  it('keeps Personal when it was chosen on purpose', () => {
    expect(resolveScope('personal', [a, b])).toEqual({ kind: 'personal' });
  });

  it('is personal for somebody with no approved organisation', () => {
    expect(resolveScope(null, [])).toEqual({ kind: 'personal' });
    expect(resolveScope(null, [org('p', 'pending')])).toEqual({ kind: 'personal' });
  });
});
