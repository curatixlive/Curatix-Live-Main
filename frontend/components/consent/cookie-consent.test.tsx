import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/consent/use-cookie-consent', () => ({
  useCookieConsent: () => ({ preference: null, ready: true, accept: vi.fn() }),
}));

import { CookieConsent } from './cookie-consent';

describe('CookieConsent', () => {
  it('offers both choices as full-height (44px) touch targets, not the compact size', () => {
    render(<CookieConsent />);
    for (const name of ['Essential only', 'Accept all']) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveClass('h-control');
      expect(button).not.toHaveClass('h-control-sm');
    }
  });
});
