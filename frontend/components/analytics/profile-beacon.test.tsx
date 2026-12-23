import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { resetProfileVisitGuard } from '@/lib/analytics/profile-visit';
import { ProfileBeacon } from './profile-beacon';

afterEach(() => {
  vi.unstubAllGlobals();
  resetProfileVisitGuard();
  window.sessionStorage.clear();
});

describe('ProfileBeacon', () => {
  it('renders nothing and never throws when the request fails', () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const { container } = render(<ProfileBeacon organizationId="o-1" />);
    expect(container).toBeEmptyDOMElement();
  });
  it('sends once under Strict Mode double-mount', async () => {
    const f = vi.fn().mockResolvedValue({});
    vi.stubGlobal('fetch', f);
    const { StrictMode } = await import('react');
    render(
      <StrictMode>
        <ProfileBeacon organizationId="o-2" />
      </StrictMode>,
    );
    expect(f).toHaveBeenCalledTimes(1);
  });
});
