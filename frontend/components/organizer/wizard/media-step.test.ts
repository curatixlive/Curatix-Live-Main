import { describe, expect, it } from 'vitest';
import { autoAlt } from './media-step';

const file = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

describe('autoAlt', () => {
  it('describes a photo from a meaningful file name', () => {
    expect(autoAlt(file('main-stage_at-dusk.jpg'), 'Night Fest')).toBe('main stage at dusk');
  });

  it('falls back to the event title for a camera-style name', () => {
    expect(autoAlt(file('IMG_4032.JPG'), 'Night Fest')).toBe('Night Fest photo');
  });

  it('never returns an empty description', () => {
    expect(autoAlt(file('1234.png'), '')).toBe('Event photo');
  });

  it('stays within the 200 character limit the server enforces', () => {
    expect(autoAlt(file(`${'a'.repeat(300)}.jpg`), 't').length).toBeLessThanOrEqual(200);
  });
});
