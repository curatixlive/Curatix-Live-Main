import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDataTable, type ColumnDef } from '@/lib/organizer/table';
import { BulkBar, DataGrid } from './data-table';

type Row = {
  id: string;
  title: string;
  status: string;
  starts_at: string;
  venue: string;
};

const COLUMNS: ColumnDef<Row>[] = [
  { key: 'title', header: 'Event', width: 280, render: (row) => row.title },
  { key: 'status', header: 'Status', width: 160, render: (row) => row.status },
  { key: 'starts_at', header: 'Date', width: 130, render: (row) => row.starts_at },
  { key: 'venue', header: 'Venue', width: 180, render: (row) => row.venue },
];

const ROWS: Row[] = [
  { id: '1', title: 'Midnight Jazz', status: 'Live', starts_at: '12 Dec 26', venue: 'Blue Frog' },
];

function Harness() {
  const table = useDataTable({
    id: 'test-sticky-events',
    columns: COLUMNS,
    rows: ROWS,
    rowId: (row) => row.id,
    defaultPinned: ['title', 'status', 'starts_at'],
  });

  return <DataGrid table={table} caption="Events" stickyHeader />;
}

describe('DataGrid sticky header and pinned columns', () => {
  it('makes the header sticky and pins Event, Status, and Date columns with cumulative left offsets', () => {
    render(<Harness />);

    const eventHeader = screen.getByRole('columnheader', { name: /Event/ });
    const statusHeader = screen.getByRole('columnheader', { name: /Status/ });
    const dateHeader = screen.getByRole('columnheader', { name: /Date/ });
    const venueHeader = screen.getByRole('columnheader', { name: /Venue/ });

    expect(eventHeader.className).toContain('sticky');
    expect(eventHeader.className).toContain('top-0');
    expect(eventHeader.style.left).toBe('44px');
    expect(statusHeader.style.left).toBe('324px');
    expect(dateHeader.style.left).toBe('484px');
    expect(venueHeader.className).toContain('top-0');
    expect(venueHeader.style.left).toBe('');

    const eventCell = screen.getByRole('cell', { name: 'Midnight Jazz' });
    const statusCell = screen.getByRole('cell', { name: 'Live' });
    const dateCell = screen.getByRole('cell', { name: '12 Dec 26' });
    const venueCell = screen.getByRole('cell', { name: 'Blue Frog' });

    expect(eventCell.className).toContain('sticky');
    expect(eventCell.style.left).toBe('44px');
    expect(statusCell.style.left).toBe('324px');
    expect(dateCell.style.left).toBe('484px');
    expect(venueCell.className).not.toContain('sticky');
  });

  it('adjusts sticky table maxHeight when rows are selected or a footer is present', () => {
    const origInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({
        top: 180,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      });

    function HeightHarness({ hasFooter }: { hasFooter: boolean }) {
      const table = useDataTable({
        id: 'test-dynamic-height',
        columns: COLUMNS,
        rows: ROWS,
        rowId: (row) => row.id,
      });
      return <DataGrid table={table} caption="Events" stickyHeader hasFooter={hasFooter} />;
    }

    try {
      const { container, rerender } = render(<HeightHarness hasFooter={false} />);
      const scroller = container.querySelector('table')?.parentElement as HTMLDivElement;
      expect(scroller.style.maxHeight).toBe('696px'); // 900 - 180 - 24

      // Selecting a row reserves space for the floating BulkBar (64px).
      fireEvent.click(screen.getAllByRole('checkbox', { name: 'Select row' })[0]);
      expect(scroller.style.maxHeight).toBe('632px'); // 900 - 180 - 24 - 64

      // Mounting a Load-more footer reserves an additional 56px.
      rerender(<HeightHarness hasFooter />);
      expect(scroller.style.maxHeight).toBe('576px'); // 900 - 180 - 24 - 64 - 56
    } finally {
      spy.mockRestore();
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origInnerHeight });
    }
  });
});

describe('BulkBar', () => {
  it('portals to document.body and offers Select all / Deselect all toggle', () => {
    const onToggleAll = vi.fn();
    const { container, rerender } = render(
      <div className="bg-surface">
        <BulkBar count={1} onClear={vi.fn()} allSelected={false} onToggleAll={onToggleAll}>
          <button type="button">Publish</button>
        </BulkBar>
      </div>,
    );

    const bar = screen.getByRole('region', { name: '1 selected' });
    expect(container.contains(bar)).toBe(false);
    expect(bar.parentElement).toBe(document.body);

    const selectAll = screen.getByRole('button', { name: 'Select all' });
    fireEvent.click(selectAll);
    expect(onToggleAll).toHaveBeenCalledTimes(1);

    rerender(
      <div className="bg-surface">
        <BulkBar count={3} onClear={vi.fn()} allSelected onToggleAll={onToggleAll}>
          <button type="button">Publish</button>
        </BulkBar>
      </div>,
    );
    expect(screen.getByRole('button', { name: 'Deselect all' })).toBeTruthy();
  });
});
