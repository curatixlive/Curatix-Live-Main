import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReviewActions } from './review-actions';

const state = { user: null as unknown, canManage: false };
vi.mock('@/lib/auth/auth-provider', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/lib/api/community-posts', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/community-posts')>()),
  fetchPostsMe: vi.fn(async () => ({ can_manage: state.canManage, liked_post_ids: [] })),
}));

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ReviewActions organizationId="o1" reviewId="r1" initialResponse={null} />
    </QueryClientProvider>,
  );
}

describe('ReviewActions', () => {
  it('draws nothing for a signed-out visitor', () => {
    state.user = null;
    const { container } = mount();
    expect(container.textContent).toBe('');
  });

  it('draws nothing for a signed-in user who cannot manage this organiser', async () => {
    state.user = { id: 'u' };
    state.canManage = false;
    const { container } = mount();
    await new Promise((r) => setTimeout(r, 50));
    expect(container.textContent).toBe('');
  });

  it('offers respond and report — and no way to remove the review — to a manager', async () => {
    state.user = { id: 'u' };
    state.canManage = true;
    mount();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Respond' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Report review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /delete review|remove review/i })).toBeNull();
  });
});
