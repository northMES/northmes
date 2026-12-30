// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DataTable,
  type DataTableColumn,
  type DataTablePaging,
  type DataTableProps,
  type DataTableSort,
} from '../../../src/ui/components/data-table/index.ts';

afterEach(cleanup);

interface Article {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly group: string;
}

// Fictional articles; the server returns them sorted and paged.
const articles: readonly Article[] = [
  { id: 'a1', code: 'AX-20411', name: 'Fläns DN80 rostfri', group: 'Flanges' },
  { id: 'a2', code: 'AX-20410', name: 'Fläns DN50 rostfri', group: 'Flanges' },
  { id: 'a3', code: 'AX-31007', name: 'Hydraulslang 12 mm', group: 'Hoses' },
];

const columns: readonly DataTableColumn<Article>[] = [
  { id: 'code', header: 'Article number', sortable: true, cell: (article) => article.code },
  { id: 'name', header: 'Name', sortable: true, cell: (article) => article.name },
  { id: 'group', header: 'Article group', cell: (article) => article.group },
];

const nameDescending: DataTableSort = { id: 'name', desc: true };

function paging(overrides: Partial<DataTablePaging> = {}): DataTablePaging {
  return {
    page: 1,
    pageSize: 3,
    totalCount: 8,
    hasPreviousPage: false,
    hasNextPage: true,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    ...overrides,
  };
}

function table(props: Partial<DataTableProps<Article>> = {}) {
  return (
    <DataTable
      label="Articles"
      columns={columns}
      rows={articles}
      getRowId={(article) => article.id}
      sort={nameDescending}
      onSortChange={vi.fn()}
      {...props}
    />
  );
}

/** The text of each cell of each body row. */
function bodyRows(): string[][] {
  const [, ...rows] = within(screen.getByRole('table', { name: 'Articles' })).getAllByRole('row');
  return rows.map((row) =>
    within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent ?? ''),
  );
}

describe('DataTable', () => {
  it('keeps focus on a row action when its details and column content change', () => {
    const view = (open: boolean) =>
      table({
        columns: [
          ...columns,
          {
            id: 'details',
            header: 'Details',
            cell: (article) => (
              <button type="button" aria-expanded={open && article.id === 'a1'}>
                {article.code} details
              </button>
            ),
          },
        ],
        rowDetails: (article) => (open && article.id === 'a1' ? 'Saved details' : null),
      });
    const { rerender } = render(view(false));
    const button = screen.getByRole('button', { name: 'AX-20411 details' });
    button.focus();
    rerender(view(true));
    expect(screen.getByRole('cell', { name: 'Saved details' }).getAttribute('colspan')).toBe('4');
    expect(document.activeElement).toBe(button);
    rerender(view(false));
    expect(document.activeElement).toBe(button);
  });
  it('E06-S03 a data table is a table named by its label, with a header per column and a row per item in the order the server sent', () => {
    render(table());

    const grid = screen.getByRole('table', { name: 'Articles' });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Article number', 'Name', 'Article group']);
    expect(bodyRows()).toEqual([
      ['AX-20411', 'Fläns DN80 rostfri', 'Flanges'],
      ['AX-20410', 'Fläns DN50 rostfri', 'Flanges'],
      ['AX-31007', 'Hydraulslang 12 mm', 'Hoses'],
    ]);
  });

  it('E06-S03 sortable headers are buttons whose aria-sort shows the sort; Enter sorts a column ascending and Space flips it, with focus on the header', async () => {
    const user = userEvent.setup();
    const onSortChange = vi.fn();
    const { rerender } = render(table({ onSortChange }));
    const header = (name: string) => screen.getByRole('columnheader', { name });

    expect(header('Name').getAttribute('aria-sort')).toBe('descending');
    expect(header('Article number').getAttribute('aria-sort')).toBe('none');
    expect(header('Article group').hasAttribute('aria-sort')).toBe(false);
    expect(within(header('Article group')).queryByRole('button')).toBeNull();

    await user.tab();
    const codeButton = screen.getByRole('button', { name: 'Article number' });
    expect(document.activeElement).toBe(codeButton);
    await user.keyboard('{Enter}');
    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'code', desc: false });

    rerender(table({ onSortChange, sort: { id: 'code', desc: false } }));
    expect(header('Article number').getAttribute('aria-sort')).toBe('ascending');
    expect(header('Name').getAttribute('aria-sort')).toBe('none');
    await user.keyboard(' ');

    expect(onSortChange).toHaveBeenLastCalledWith({ id: 'code', desc: true });
    expect(document.activeElement).toBe(codeButton);
  });

  it('E06-S03 the pager shows the row range and moves with Next and Previous, and Tab skips a disabled Previous', async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    render(table({ columns: columns.slice(2), paging: paging({ onNext }) }));

    expect(screen.getByText('Rows 1 to 3 of 8')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Previous' }).hasAttribute('disabled')).toBe(true);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
    await user.keyboard('{Enter}');

    expect(onNext).toHaveBeenCalledOnce();
  });

  it('#77 keeps Next focused and blocks repeated activation while the next page loads', async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const { rerender } = render(table({ paging: paging({ onNext }) }));
    const next = screen.getByRole('button', { name: 'Next' });
    next.focus();
    await user.keyboard('{Enter}');
    rerender(table({ stale: true, paging: paging({ hasNextPage: false, onNext }) }));
    expect(next.getAttribute('aria-disabled')).toBe('true');
    await user.keyboard('{Enter}');
    expect(onNext).toHaveBeenCalledOnce();
    rerender(table({ paging: paging({ page: 2, hasPreviousPage: true, onNext }) }));
    expect(document.activeElement).toBe(next);
    await user.keyboard('{Enter}');
    expect(onNext).toHaveBeenCalledTimes(2);
  });

  it('E06-S03 the last page shows the rest of the range, and focus moves from Next to Previous when Next becomes disabled', async () => {
    const user = userEvent.setup();
    const onNext = vi.fn();
    const { rerender } = render(
      table({ paging: paging({ page: 2, hasPreviousPage: true, onNext }) }),
    );
    expect(screen.getByText('Rows 4 to 6 of 8')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Next' }));

    rerender(
      table({
        rows: articles.slice(0, 2),
        paging: paging({ page: 3, hasPreviousPage: true, hasNextPage: false, onNext }),
      }),
    );

    expect(screen.getByText('Rows 7 to 8 of 8')).toBeDefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Previous' }));
  });

  it('E06-S03 a list without a total shows Previous and Next without a row range', () => {
    render(table({ paging: paging({ totalCount: undefined }) }));

    expect(screen.queryByText(/^Rows /)).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDefined();
  });

  it('E06-S03 a loading table keeps its header and sort buttons, is busy, and shows skeleton rows in place of the rows', () => {
    render(table({ loading: true }));

    const grid = screen.getByRole('table', { name: 'Articles' });
    expect(grid.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Article number' })).toBeDefined();
    expect(within(grid).queryByText('AX-20411')).toBeNull();
    expect(within(grid).getAllByRole('row', { hidden: true }).length).toBeGreaterThan(1);
  });

  // The end alignment of a numeric column is read from computed style in e2e/design-rules.spec.ts.
  it('E02-S05 a hidden header still names its column', () => {
    interface Line {
      readonly id: string;
      readonly quantity: string;
    }
    const lineColumns: readonly DataTableColumn<Line>[] = [
      { id: 'quantity', header: 'Quantity', numeric: true, cell: (line) => line.quantity },
      { id: 'actions', header: 'Actions', headerHidden: true, cell: () => 'Release' },
    ];
    render(
      <DataTable
        label="Lines"
        columns={lineColumns}
        rows={[{ id: 'l1', quantity: '1,200' }]}
        getRowId={(line) => line.id}
      />,
    );

    const grid = screen.getByRole('table', { name: 'Lines' });
    expect(within(grid).getByRole('columnheader', { name: 'Actions' })).toBeDefined();
    expect(within(grid).getByRole('cell', { name: 'Release' })).toBeDefined();
  });

  it('E06-S06 a stale table keeps the rows and row range it shows and is busy, with focus on the header used, until the next rows arrive (ui-222, LI7)', async () => {
    const user = userEvent.setup();
    const { rerender } = render(table({ paging: paging() }));
    await user.click(screen.getByRole('button', { name: 'Article number' }));
    const used = document.activeElement;

    rerender(table({ stale: true, paging: paging({ page: 2, totalCount: undefined }) }));

    const grid = screen.getByRole('table', { name: 'Articles' });
    expect(grid.getAttribute('aria-busy')).toBe('true');
    expect(bodyRows().map(([code]) => code)).toEqual(['AX-20411', 'AX-20410', 'AX-31007']);
    expect(screen.getByText('Rows 1 to 3 of 8')).toBeDefined();
    expect(document.activeElement).toBe(used);

    rerender(table({ rows: articles.slice(2), paging: paging({ page: 2, totalCount: 4 }) }));

    expect(grid.getAttribute('aria-busy')).toBeNull();
    expect(bodyRows().map(([code]) => code)).toEqual(['AX-31007']);
    expect(screen.getByText('Rows 4 to 4 of 4')).toBeDefined();
    expect(document.activeElement).toBe(used);
  });

  it('E05-S06 a grouped table draws one header row per group with its name and count, its rows under it, an empty group with its line, and a footer', () => {
    render(
      table({
        rows: [],
        groups: [
          { id: 'flanges', label: 'Flanges', count: '2 articles', rows: articles.slice(0, 2) },
          { id: 'hoses', label: 'Hoses', count: '1 article', rows: articles.slice(2) },
          { id: 'seals', label: 'Seals', count: '0 articles', rows: [], empty: 'No seals yet' },
        ],
        footer: '3 groups, 3 articles',
      }),
    );

    const grid = screen.getByRole('table', { name: 'Articles' });
    const groupHeaders = within(grid)
      .getAllByRole('rowheader')
      .map((cell) => [cell.textContent, cell.getAttribute('scope'), cell.getAttribute('colspan')]);
    expect(groupHeaders).toEqual([
      ['Flanges2 articles', 'rowgroup', '3'],
      ['Hoses1 article', 'rowgroup', '3'],
      ['Seals0 articles', 'rowgroup', '3'],
    ]);
    const rowgroups = within(grid).getAllByRole('rowgroup').slice(1);
    expect(
      rowgroups.map((group) =>
        within(group)
          .queryAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['AX-20411', 'Fläns DN80 rostfri', 'Flanges', 'AX-20410', 'Fläns DN50 rostfri', 'Flanges'],
      ['AX-31007', 'Hydraulslang 12 mm', 'Hoses'],
      ['No seals yet'],
    ]);
    expect(screen.getByText('3 groups, 3 articles')).toBeDefined();
  });

  it("E05-S06 a grouped table's pager shows the row range of the rows in its groups, without the header rows", () => {
    render(
      table({
        rows: [],
        groups: [
          { id: 'flanges', label: 'Flanges', count: '2 articles', rows: articles.slice(0, 2) },
          { id: 'hoses', label: 'Hoses', count: '1 article', rows: articles.slice(2) },
        ],
        paging: paging(),
      }),
    );

    expect(screen.getByText('Rows 1 to 3 of 8')).toBeDefined();
  });

  it('E06-S03 a hidden column leaves the header and every row, and the others keep their order', () => {
    render(table({ rows: articles, hiddenColumns: ['group'] }));

    const grid = screen.getByRole('table', { name: 'Articles' });
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Article number', 'Name']);
    expect(within(grid).getAllByRole('row')[1]?.textContent).toBe('AX-20411Fläns DN80 rostfri');
  });

  it("E06-S03 a group that opens and closes has a button in its header row that tells whether it is open, and a closed group's rows leave", async () => {
    const user = userEvent.setup();
    const toggled: [string, boolean][] = [];
    render(
      table({
        rows: [],
        groups: [
          {
            id: 'flanges',
            label: 'Flanges',
            count: '2 articles',
            rows: articles.slice(0, 2),
            expanded: true,
            onExpandedChange: (open) => toggled.push(['flanges', open]),
          },
          {
            id: 'hoses',
            label: 'Hoses',
            count: '1 article',
            rows: [],
            expanded: false,
            onExpandedChange: (open) => toggled.push(['hoses', open]),
          },
        ],
      }),
    );

    const flanges = screen.getByRole('button', { name: 'Flanges 2 articles' });
    const hoses = screen.getByRole('button', { name: 'Hoses 1 article' });
    expect([flanges.getAttribute('aria-expanded'), hoses.getAttribute('aria-expanded')]).toEqual([
      'true',
      'false',
    ]);
    expect(screen.queryByText('Hydraulslang 12 mm')).toBeNull();
    await user.click(hoses);
    await user.click(flanges);

    expect(toggled).toEqual([
      ['hoses', true],
      ['flanges', false],
    ]);
  });

  it('E06-S03 a header menu sits in the last header cell, and every row has an empty cell under it that assistive technology skips (#875)', () => {
    render(table({ headerMenu: <button type="button">Columns</button> }));
    const grid = screen.getByRole('table', { name: 'Articles' });
    const headers = within(grid).getAllByRole('columnheader');
    expect(headers).toHaveLength(columns.length + 1);
    const last = headers[headers.length - 1] as HTMLElement;
    expect(within(last).getByRole('button', { name: 'Columns' })).toBeDefined();
    for (const row of bodyRows()) expect(row).toHaveLength(columns.length);
    const [, ...rows] = within(grid).getAllByRole('row');
    for (const row of rows) {
      const cells = row.querySelectorAll('td');
      expect(cells).toHaveLength(columns.length + 1);
      expect(cells[cells.length - 1]?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('E06-S03 a loading table with a header menu gives its skeleton rows the empty cell too (#875)', () => {
    render(table({ headerMenu: <button type="button">Columns</button>, loading: true }));
    const grid = screen.getByRole('table', { name: 'Articles' });
    const [, ...rows] = within(grid).getAllByRole('row');
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.querySelectorAll('td')).toHaveLength(columns.length + 1);
      expect(row.lastElementChild?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it("E06-S03 a grouped table's group row spans the header menu's column (#875)", () => {
    render(
      table({
        headerMenu: <button type="button">Columns</button>,
        groups: [
          { id: 'flanges', label: 'Flanges', count: '2 articles', rows: articles.slice(0, 2) },
        ],
      }),
    );
    const groupRow = screen
      .getByRole('table', { name: 'Articles' })
      .querySelector('th[scope="rowgroup"]');
    expect(groupRow?.getAttribute('colspan')).toBe(String(columns.length + 1));
  });
});
