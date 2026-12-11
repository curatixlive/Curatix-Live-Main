import { describe, expect, it } from 'vitest';
import { breakdownCsv, FUNNEL_COLUMNS, seriesCsv } from './analytics-csv';
import { toCsv } from './table';

describe('analytics CSV', () => {
  it('writes money in major units', () => {
    const csv = seriesCsv('revenue', true, [{ date: '2026-12-01', value: 123456 }]);
    expect(csv.split('\r\n')[1]).toBe('2026-12-01,1234.56');
  });

  it('keeps counts as counts', () => {
    expect(seriesCsv('bookings', false, [{ date: '2026-12-01', value: 7 }]).split('\r\n')[1]).toBe(
      '2026-12-01,7',
    );
  });

  it('neutralises a formula in an event name', () => {
    const csv = breakdownCsv('Event', true, [{ label: '=HYPERLINK("x")', value: 100 }]);
    expect(csv.split('\r\n')[1].startsWith('"\'=HYPERLINK')).toBe(true);
  });

  it('leaves a null rate blank rather than 0', () => {
    const csv = toCsv(FUNNEL_COLUMNS, [
      {
        id: 'e',
        title: 'T',
        status: 'live',
        bookings_started: 0,
        bookings_paid: 0,
        conversion_pct: null,
        tickets_sold: 0,
        capacity: 0,
        quota_fill_pct: null,
        revenue_minor: 0,
        repeat_attendee_pct: null,
      } as never,
    ]);
    expect(csv.split('\r\n')[1]).toBe('T,live,0,0,,0,0,,0.00,');
  });
});
