import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordProfileVisit, resetProfileVisitGuard } from './profile-visit';

const ORG = '3f1d9c22-0000-4000-8000-000000000001';

describe('recordProfileVisit', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetProfileVisitGuard();
    window.sessionStorage.clear();
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sends once even if an effect runs twice (React Strict Mode)', () => {
    expect(recordProfileVisit(ORG)).toBe(true);
    expect(recordProfileVisit(ORG)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('suppresses a repeat within the half hour but not after it', () => {
    const t = 1_000_000;
    expect(recordProfileVisit(ORG, t)).toBe(true);
    resetProfileVisitGuard(); // a fresh page load in the same tab
    expect(recordProfileVisit(ORG, t + 10 * 60 * 1000)).toBe(false);
    expect(recordProfileVisit(ORG, t + 31 * 60 * 1000)).toBe(true);
  });

  it('carries a beacon_id and nothing personal, with no credentials', () => {
    recordProfileVisit(ORG);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain(`/organizations/${ORG}/engagement`);
    expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit' });
    const sent = JSON.parse(init.body as string);
    expect(Object.keys(sent)).toEqual(['beacon_id']);
    expect(sent.beacon_id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('swallows a failing request', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(() => recordProfileVisit(ORG)).not.toThrow();
    await Promise.resolve();
  });

  it('never throws when storage or fetch themselves are broken', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.stubGlobal('fetch', () => {
      throw new Error('nope');
    });
    expect(() => recordProfileVisit(ORG)).not.toThrow();
  });
});
