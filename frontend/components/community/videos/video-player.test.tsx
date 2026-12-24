import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetVideoPlayGuard } from '@/lib/analytics/profile-visit';
import { VideoPlayer } from './video-player';

const video = {
  id: 'v1',
  title: 'Aftermovie',
  embed_url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
  watch_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  thumbnail_url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  is_vertical: false,
};

describe('VideoPlayer', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetVideoPlayGuard();
    fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
  });

  it('loads nothing from the provider until Play is pressed', () => {
    const { container } = render(<VideoPlayer organizationId="o1" video={video} />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Play video: Aftermovie/ })).toBeTruthy();
  });

  it('presses play: sandboxed iframe from the allow-list and ONE play beacon', () => {
    const { container } = render(<VideoPlayer organizationId="o1" video={video} />);
    fireEvent.click(screen.getByRole('button', { name: /Play video/ }));
    const frame = container.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toMatch(
      /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/,
    );
    expect(frame.getAttribute('sandbox')).toContain('allow-scripts');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('/organizations/o1/engagement');
    const sent = JSON.parse((init as RequestInit).body as string);
    expect(sent.kind).toBe('video_play');
    expect(Object.keys(sent).sort()).toEqual(['beacon_id', 'kind']);
    expect((init as RequestInit).credentials).toBe('omit');
  });

  it('counts the same video once per half hour in a tab', () => {
    const { unmount } = render(<VideoPlayer organizationId="o1" video={video} />);
    fireEvent.click(screen.getByRole('button', { name: /Play video/ }));
    unmount();
    render(<VideoPlayer organizationId="o1" video={video} />);
    fireEvent.click(screen.getByRole('button', { name: /Play video/ }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never frames a host that is not on the allow-list; it links out instead', () => {
    const { container } = render(
      <VideoPlayer
        organizationId="o1"
        video={{ ...video, embed_url: 'https://evil.example/embed/dQw4w9WgXcQ' }}
      />,
    );
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('button')).toBeNull();
    const link = screen.getByRole('link', { name: /Watch/ });
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});
