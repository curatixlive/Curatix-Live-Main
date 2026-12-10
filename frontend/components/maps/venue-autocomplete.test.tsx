import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMapsConfig = vi.fn();
const fetchVenueSuggestions = vi.fn();
const fetchPlaceDetail = vi.fn();

vi.mock('@/lib/api/maps', () => ({
  fetchMapsConfig: () => fetchMapsConfig(),
  fetchVenueSuggestions: (params: unknown) => fetchVenueSuggestions(params),
  fetchPlaceDetail: (id: string, token: string) => fetchPlaceDetail(id, token),
}));

import { VenueAutocomplete } from './venue-autocomplete';

function renderBox(onChange = vi.fn(), props: { value?: string; placeId?: string; city?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <VenueAutocomplete
        value={props.value ?? ''}
        placeId={props.placeId}
        // The field is disabled until a city is chosen, so tests default to one.
        city={props.city ?? 'Mumbai'}
        onChange={onChange}
      />
    </QueryClientProvider>,
  );
  return onChange;
}

const flush = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
};

describe('VenueAutocomplete', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMapsConfig.mockResolvedValue({ available: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('says it is searching while the map service is still answering', async () => {
    fetchVenueSuggestions.mockReturnValue(new Promise(() => undefined)); // never resolves
    renderBox();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Prithvi' } });
    await flush();
    expect(screen.getByText(/searching places/i)).toBeTruthy();
  });

  it('replaces the indicator with the suggestions, and picking one fills the venue', async () => {
    fetchVenueSuggestions.mockResolvedValue({
      data: [
        {
          place_id: 'osm:W1~19.1~72.8~Mumbai~Prithvi%20Theatre',
          description: 'Prithvi Theatre, Mumbai',
          main_text: 'Prithvi Theatre',
          secondary_text: 'Mumbai',
          types: [],
        },
      ],
    });
    fetchPlaceDetail.mockResolvedValue({
      place_id: 'osm:W1~19.1~72.8~Mumbai~Prithvi%20Theatre',
      name: 'Prithvi Theatre',
      city: 'Mumbai',
      latitude: 19.1,
      longitude: 72.8,
    });
    const onChange = renderBox();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Prithvi' } });
    await flush();
    await flush(); // the debounce fires, THEN the request resolves
    expect(screen.queryByText(/searching places/i)).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /Prithvi Theatre/ }));
    await flush();
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ venue: 'Prithvi Theatre', city: 'Mumbai', latitude: 19.1 }),
    );
  });

  it('says Pinned for a venue that was already pinned when the form opened', async () => {
    renderBox(vi.fn(), { value: 'Prithvi Theatre', placeId: 'osm:W1~19.1~72.8~Mumbai~Prithvi' });
    await flush();
    expect(screen.getByText(/^Pinned\./)).toBeTruthy();
    expect(screen.queryByText(/Not pinned/)).toBeNull();
  });

  it('says Not pinned for a typed venue with no saved place', async () => {
    renderBox(vi.fn(), { value: 'My garage' });
    await flush();
    expect(screen.getByText(/Not pinned to a place/)).toBeTruthy();
  });

  it('asks the venue endpoint — never the general one with a Places type', async () => {
    fetchVenueSuggestions.mockResolvedValue({ data: [] });
    renderBox();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Taj' } });
    await flush();
    expect(fetchVenueSuggestions).toHaveBeenCalled();
    expect(JSON.stringify(fetchVenueSuggestions.mock.calls[0])).not.toContain('establishment');
  });

  it('closes the suggestion list on Escape and reopens it on ArrowDown', async () => {
    fetchVenueSuggestions.mockResolvedValue({
      data: [
        {
          place_id: 'osm:W1~19.1~72.8~Mumbai~Prithvi%20Theatre',
          description: 'Prithvi Theatre, Mumbai',
          main_text: 'Prithvi Theatre',
          secondary_text: 'Mumbai',
          types: [],
        },
      ],
    });
    renderBox();
    const input = screen.getByRole('combobox');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'Prithvi' } });
    await flush();
    await flush();
    expect(screen.getByRole('option', { name: /Prithvi Theatre/ })).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('option')).toBeNull();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Prithvi Theatre/ })).toBeTruthy();
  });

  it('stays disabled until a city is chosen', () => {
    renderBox(vi.fn(), { city: '' });
    expect((screen.getByRole('combobox') as HTMLInputElement).disabled).toBe(true);
  });
});
