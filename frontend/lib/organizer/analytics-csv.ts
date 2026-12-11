import type {
  LabelValue,
  OrganizerFunnelRow,
  SeriesMetric,
  SeriesPoint,
} from '@/lib/api/organizer';
import { downloadCsv, toCsv, type ColumnDef } from './table';

/**
 * CSV exports for the Global Analytics page.
 *
 * MAJOR UNITS for money, like the tier export: a CSV is opened by a human and
 * summed by a formula, and paise there would make every total wrong by 100x.
 * Every cell goes through `toCsv`, whose `escapeCsv` neutralises a leading
 * `= + - @` so an event title cannot become a spreadsheet formula.
 */

const major = (minor: number) => (minor / 100).toFixed(2);

function slug(value: string): string {
  return (
    value
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'export'
  );
}

export function seriesCsv(metric: SeriesMetric, money: boolean, points: SeriesPoint[]): string {
  const columns: ColumnDef<SeriesPoint>[] = [
    {
      key: 'date',
      header: 'Date (IST)',
      width: 120,
      render: (p) => p.date,
      exportValue: (p) => p.date,
    },
    {
      key: 'value',
      header: money ? `${metric} (INR)` : metric,
      width: 120,
      numeric: true,
      render: (p) => p.value,
      exportValue: (p) => (money ? major(p.value) : p.value),
    },
  ];
  return toCsv(columns, points);
}

export function exportSeries(
  metric: SeriesMetric,
  money: boolean,
  points: SeriesPoint[],
  window: string,
): void {
  downloadCsv(`${slug(`${metric}-${window}`)}.csv`, seriesCsv(metric, money, points));
}

export function breakdownCsv(label: string, money: boolean, items: LabelValue[]): string {
  const columns: ColumnDef<LabelValue>[] = [
    {
      key: 'label',
      header: label,
      width: 240,
      render: (i) => i.label,
      exportValue: (i) => i.label,
    },
    {
      key: 'value',
      header: money ? 'Revenue (INR)' : 'Count',
      width: 120,
      numeric: true,
      render: (i) => i.value,
      exportValue: (i) => (money ? major(i.value) : i.value),
    },
  ];
  return toCsv(columns, items);
}

export function exportBreakdown(
  name: string,
  label: string,
  money: boolean,
  items: LabelValue[],
): void {
  downloadCsv(`${slug(name)}.csv`, breakdownCsv(label, money, items));
}

const pct = (value: number | null) => (value === null ? '' : value.toFixed(1));

export const FUNNEL_COLUMNS: ColumnDef<OrganizerFunnelRow>[] = [
  {
    key: 'title',
    header: 'Event',
    width: 240,
    render: (r) => r.title,
    exportValue: (r) => r.title,
  },
  {
    key: 'status',
    header: 'Status',
    width: 100,
    render: (r) => r.status,
    exportValue: (r) => r.status,
  },
  {
    key: 'started',
    header: 'Bookings started',
    width: 100,
    numeric: true,
    render: (r) => r.bookings_started,
    exportValue: (r) => r.bookings_started,
  },
  {
    key: 'paid',
    header: 'Bookings paid',
    width: 100,
    numeric: true,
    render: (r) => r.bookings_paid,
    exportValue: (r) => r.bookings_paid,
  },
  {
    key: 'conversion',
    header: 'Conversion %',
    width: 100,
    numeric: true,
    render: (r) => pct(r.conversion_pct),
    exportValue: (r) => pct(r.conversion_pct),
  },
  {
    key: 'sold',
    header: 'Tickets sold',
    width: 100,
    numeric: true,
    render: (r) => r.tickets_sold,
    exportValue: (r) => r.tickets_sold,
  },
  {
    key: 'capacity',
    header: 'Capacity',
    width: 100,
    numeric: true,
    render: (r) => r.capacity,
    exportValue: (r) => r.capacity,
  },
  {
    key: 'fill',
    header: 'Quota fill %',
    width: 100,
    numeric: true,
    render: (r) => pct(r.quota_fill_pct),
    exportValue: (r) => pct(r.quota_fill_pct),
  },
  {
    key: 'revenue',
    header: 'Revenue (INR)',
    width: 120,
    numeric: true,
    render: (r) => r.revenue_minor,
    exportValue: (r) => major(r.revenue_minor),
  },
  {
    key: 'repeat',
    header: 'Repeat attendee %',
    width: 120,
    numeric: true,
    render: (r) => pct(r.repeat_attendee_pct),
    exportValue: (r) => pct(r.repeat_attendee_pct),
  },
];

export function exportFunnel(rows: OrganizerFunnelRow[]): void {
  downloadCsv('conversion-by-event.csv', toCsv(FUNNEL_COLUMNS, rows));
}
