import { describe, expect, it } from 'vitest';
import { toCsv } from '@/lib/organizer/table';
import type { AttendeeRow } from '@/lib/api/organizer';
import { EXPORT_COLUMNS } from './attendee-checkins-list';
import { TIER_EXPORT_COLUMNS } from './audit-logs-tables';

const row: AttendeeRow = {
  ticket_id: 'tk-1',
  holder_name: 'Asha Rao',
  holder_email: 'asha@example.com',
  is_reassigned: false,
  buyer_name: 'Asha Rao',
  buyer_email: 'asha@example.com',
  phone: '+919812345678',
  ticket_type_id: 't1',
  ticket_type: 'VIP',
  status: 'used',
  used_at: '2026-12-10T15:00:00.000Z',
  gate: 'Gate A',
  seat_label: 'A1',
  seat_section: 'Front',
  booking_id: 'bk-1',
  created_at: '2026-12-01T00:00:00.000Z',
};

describe('door-list CSV export', () => {
  it('carries the identity columns, not only the status ones', () => {
    // Every column rendered a string but declared no exportValue, so toCsv
    // wrote an empty cell for name, email, phone, ticket type, seat, section,
    // gate and ticket id — a door list with nobody's name on it.
    const [header, line] = toCsv(EXPORT_COLUMNS, [row]).split('\r\n');
    expect(header.split(',')[0]).toBe('Name');
    expect(line).toContain('Asha Rao');
    expect(line).toContain('asha@example.com');
    expect(line).toContain('+919812345678');
    expect(line).toContain('VIP');
    expect(line).toContain('A1');
    expect(line).toContain('Front');
    expect(line).toContain('Gate A');
    expect(line).toContain('tk-1');
    expect(line).toContain('Checked in');
  });

  it('writes the tier name in the tier export', () => {
    const csv = toCsv(TIER_EXPORT_COLUMNS, [
      {
        id: 't1',
        name: 'Early Bird',
        price_minor: 29900,
        quantity: 100,
        sold: 10,
        reserved: 0,
        revenue_minor: 299000,
        orders: 5,
        seats: 10,
        charged_minor: 299000,
        per_person_minor: 29900,
        is_past: false,
        is_deleted: false,
      },
    ]);
    expect(csv.split('\r\n')[1].startsWith('Early Bird,')).toBe(true);
  });
});
