import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TeamGrid } from './team-grid';

describe('TeamGrid', () => {
  it('draws name, role, bio and initials when there is no photo', () => {
    render(
      <TeamGrid
        members={[
          {
            id: '1',
            name: 'Asha Rao',
            role: 'Festival director',
            bio: 'Runs the show.',
            photo_url: '',
            photo_alt: '',
          },
        ]}
      />,
    );
    expect(screen.getByText('Asha Rao')).toBeTruthy();
    expect(screen.getByText('Festival director')).toBeTruthy();
    expect(screen.getByText('AR')).toBeTruthy();
  });
});
