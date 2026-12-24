import * as React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CommunityPost } from '@/lib/api/community-posts';
import { PostCard } from './post-card';

vi.mock('@/lib/auth/auth-provider', () => ({
  useAuth: () => ({ user: (globalThis as { __user?: unknown }).__user ?? null }),
}));
vi.mock('./comments', () => ({ Comments: () => <div>thread</div> }));
vi.mock('./report-dialog', () => ({ ReportDialog: () => null }));

const post: CommunityPost = {
  id: 'p1',
  organization_id: 'o1',
  body: 'Doors open at seven.',
  author: 'Asha',
  is_pinned: true,
  published_at: '2026-12-24T10:00:00Z',
  like_count: 4,
  comment_count: 2,
  media: [
    { id: 'm1', kind: 'image', url: 'u', thumbnail_url: 'u', alt_text: 'The stage', position: 0 },
  ],
  comment_preview: [
    { id: 'c1', body: 'Cannot wait', created_at: '', author: 'Ravi', is_organizer: false },
  ],
};

function setup(overrides: Partial<React.ComponentProps<typeof PostCard>> = {}) {
  const props = {
    post,
    organiserName: 'Groove Collective',
    liked: false,
    canManage: false,
    returnTo: '/organiser/x/posts',
    shareUrl: 'https://x.test/organiser/x/posts',
    onLike: vi.fn().mockResolvedValue(undefined),
    onRequireAuth: vi.fn(),
    ...overrides,
  };
  render(<PostCard {...props} />);
  return props;
}

describe('PostCard', () => {
  it('shows the pin, the photo with its alt text and a comment preview', () => {
    (globalThis as { __user?: unknown }).__user = null;
    setup();
    expect(screen.getByText('Pinned')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Open photo: The stage/ })).toBeTruthy();
    expect(screen.getByText('Cannot wait')).toBeTruthy();
  });

  it('asks a signed-out visitor to sign in instead of liking', () => {
    (globalThis as { __user?: unknown }).__user = null;
    const p = setup();
    fireEvent.click(screen.getByRole('button', { name: /Like this post/ }));
    expect(p.onRequireAuth).toHaveBeenCalled();
    expect(p.onLike).not.toHaveBeenCalled();
  });

  it('flips the heart at once and rolls it back when the server refuses', async () => {
    (globalThis as { __user?: unknown }).__user = { id: 'u' };
    let reject!: (e: Error) => void;
    const onLike = vi.fn(() => new Promise<void>((_, r) => (reject = r)));
    setup({ onLike });
    const heart = screen.getByRole('button', { name: /Like this post/ });
    fireEvent.click(heart);
    expect(screen.getByRole('button', { name: /Unlike this post/ }).textContent).toContain('5');
    reject(new Error('nope'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Like this post/ }).textContent).toContain('4'),
    );
  });

  it('offers manage actions only to a manager', () => {
    (globalThis as { __user?: unknown }).__user = { id: 'u' };
    const onManage = vi.fn();
    setup({ canManage: true, onManage });
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Unpin/ }));
    expect(onManage).toHaveBeenCalledWith(post, 'unpin');
  });

  it('opens the thread on demand', () => {
    (globalThis as { __user?: unknown }).__user = null;
    setup();
    expect(screen.queryByText('thread')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /comments/ }));
    expect(screen.getByText('thread')).toBeTruthy();
  });
});
