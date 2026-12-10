import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./client', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn().mockResolvedValue({ id: 'c1' }),
    patch: vi.fn().mockResolvedValue({}),
    put: vi.fn().mockResolvedValue({}),
    delete: vi.fn().mockResolvedValue({}),
  },
}));

import { HOMEPAGE_PURGED_EVENT, publishCampaign, createFeaturedCity } from './cms';
import { api } from './client';

describe('Studio writes purge the public front page', () => {
  beforeEach(() => vi.mocked(api.post).mockResolvedValue({ id: 'c1' }));
  afterEach(() => vi.unstubAllGlobals());

  it('POSTs the revalidate route and announces it after a publish', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    const heard = vi.fn();
    window.addEventListener(HOMEPAGE_PURGED_EVENT, heard);

    await publishCampaign('c1');

    expect(api.post).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith('/api/revalidate-homepage', { method: 'POST' });
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(HOMEPAGE_PURGED_EVENT, heard);
  });

  it('does not purge when the write itself fails', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.mocked(api.post).mockRejectedValueOnce(new Error('boom'));

    await expect(createFeaturedCity({ name: 'Pune' } as never)).rejects.toThrow('boom');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failing purge never fails the save', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    await expect(publishCampaign('c1')).resolves.toBeDefined();
  });
});
