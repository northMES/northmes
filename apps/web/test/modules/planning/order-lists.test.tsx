// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { renderGanttRoute, renderPlanningAt, sourceOf } from './gantt-fixtures.tsx';

afterEach(cleanup);

/** The order numbers of the table's rows, in their order. */
function orderRows(): string[] {
  return Array.from(document.querySelectorAll('[data-order]')).map(
    (row) => row.getAttribute('data-order') ?? '',
  );
}

/** The ids of the customer order line rows, in their order. */
function lineRows(): string[] {
  return Array.from(document.querySelectorAll('[data-line]')).map(
    (row) => row.getAttribute('data-line') ?? '',
  );
}

/** A filter menu's button, apart from a sort header of the same name. */
function filterButton(label: string): HTMLElement {
  const button = screen
    .getAllByRole('button', { name: label })
    .find((each) => each.getAttribute('aria-haspopup') === 'menu');
  if (button === undefined) throw new Error(`No ${label} filter menu`);
  return button;
}

/** The status line above a list. */
function statusLine(): string {
  return document.querySelector('[data-list-status]')?.textContent ?? '';
}

/** The table row of an order or a line, found through the data attribute its first cell carries. */
function rowOf(attribute: 'data-order' | 'data-line', value: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`[${attribute}="${value}"]`)?.closest('tr');
  if (row === null || row === undefined) throw new Error(`No row ${value}`);
  return row;
}

describe('the production orders list (plan 07; design #687, PL1 to PL3)', () => {
  it('PL3 opens the page containing a shared order and clears its selection on a new sort', async () => {
    const snapshot = g1Snapshot();
    const sample = snapshot.productionOrders[0];
    if (!sample) throw new Error('Missing example order');
    const productionOrders = Array.from({ length: 14 }, (_, index) => ({
      ...sample,
      number: String(2000 + index),
      id: `po-${2000 + index}`,
    }));
    const router = renderGanttRoute(
      { order: 'po-2013', sort: 'order' },
      sourceOf({ ...snapshot, productionOrders }),
      'orders',
    );
    await screen.findByText('Rows 13 to 14 of 14');
    expect(
      screen.getByRole('button', { name: 'Preview order 2013' }).getAttribute('aria-current'),
    ).toBe('true');
    const table = screen.getByRole('table', { name: 'Production orders' });
    await userEvent.click(within(table).getByRole('button', { name: 'Article' }));
    await screen.findByText('Rows 1 to 12 of 14');
    expect(router.state.location.search.order).toBeUndefined();
    expect(router.state.location.search.occurrence).toBeUndefined();
  });

  it('PL3 pages a large group by 12 without losing filters, totals or row spacing', async () => {
    const snapshot = g1Snapshot();
    const sample = snapshot.productionOrders.find((order) => order.number === '1001');
    if (!sample) throw new Error('Missing example order');
    const productionOrders = Array.from({ length: 14 }, (_, index) => ({
      ...sample,
      number: String(2000 + index),
      id: `po-${2000 + index}`,
    }));
    const router = renderGanttRoute(
      { group: 'article', status: 'planned', sort: 'order' },
      sourceOf({ ...snapshot, productionOrders }),
      'orders',
    );
    await screen.findByText('Rows 1 to 12 of 14');
    expect(orderRows()).toHaveLength(12);
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Rows 13 to 14 of 14');
    expect(orderRows()).toEqual(['2012', '2013']);
    expect(screen.getByRole('button', { name: /^Bracket L 14 orders/ })).toBeTruthy();
    expect(router.state.location.search).toMatchObject({
      group: 'article',
      status: 'planned',
      sort: 'order',
      page: 2,
    });
    const density = screen.getByRole('combobox', { name: 'Rows' });
    await userEvent.selectOptions(density, 'Roomy');
    expect(orderRows()).toEqual(['2012', '2013']);
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await screen.findByText('Rows 1 to 12 of 14');
    expect(within(density).getByRole('option', { selected: true }).textContent).toBe('Roomy');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Rows 13 to 14 of 14');
    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search production orders' }),
      '2000',
    );
    await waitFor(() => expect(orderRows()).toEqual(['2000']));
    expect(router.state.location.search.page).toBeUndefined();
  });

  it('PL1 filters by the example plant day, keeping overdue separate from projected lateness', async () => {
    const snapshot = g1Snapshot();
    const productionOrders = snapshot.productionOrders.map((order) =>
      order.number === '1002' ? { ...order, deadlineMs: undefined } : order,
    );
    const router = renderGanttRoute(
      {},
      sourceOf({ ...snapshot, productionOrders, nowMs: Date.parse('2026-11-04T23:30:00Z') }),
      'orders',
    );
    await screen.findByRole('heading', { name: /Gear blank/ });
    const due = screen.getByRole('combobox', { name: 'Deadline' });
    expect(screen.getByText('Deadline', { selector: 'label' }).getAttribute('for')).toBe(due.id);
    await userEvent.selectOptions(due, 'Due today');
    await waitFor(() => expect(orderRows()).toEqual(['1002']));
    expect(rowOf('data-order', '1002').textContent).toContain('2026-11-05');
    expect(rowOf('data-order', '1002').textContent).not.toContain('Overdue');
    await userEvent.selectOptions(due, 'Due tomorrow');
    await waitFor(() => expect(orderRows()).toEqual(['1001', '1004']));
    await userEvent.selectOptions(due, 'Overdue');
    await waitFor(() => expect(orderRows()).toEqual(['1003']));
    expect(router.state.location.search).toEqual({ due: 'overdue' });
    expect(rowOf('data-order', '1003').textContent).toContain('Overdue');
    await userEvent.selectOptions(due, 'Due today');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
    await screen.findByRole('heading', { name: 'No production orders match these filters' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(orderRows()).toHaveLength(6));
  });

  it('PL1 pairs operation placement with its cycle only after release', async () => {
    const snapshot = g1Snapshot();
    const productionOrders = snapshot.productionOrders.map((order) =>
      order.number === '1001' ? { ...order, status: 'released' as const } : order,
    );
    renderGanttRoute({}, sourceOf({ ...snapshot, productionOrders }), 'orders');
    const planned = await screen.findByRole('region', { name: /Gear blank/ });
    expect(planned.textContent).toContain('MILL1');
    expect(planned.textContent).not.toContain('Cycle at release');
    await userEvent.click(screen.getByRole('button', { name: 'Preview order 1001' }));
    const released = screen.getByRole('region', { name: /Bracket L/ });
    const operations = within(released).getAllByRole('listitem');
    expect(operations[0]?.textContent).toMatch(
      /Turn.*1001\.10.*Placement.*CNC1.*Cycle at release.*30 s/,
    );
    expect(operations[1]?.textContent).toMatch(
      /Mill.*1001\.20.*Placement.*CNC2.*Cycle at release.*60 s/,
    );
  });

  it('PL1 shows stock numbers and units and omits totals across different or unknown units', async () => {
    const snapshot = g1Snapshot();
    const productionOrders = snapshot.productionOrders.map((order) => ({
      ...order,
      article:
        order.number === '1003'
          ? '30-2011'
          : order.number === '1004'
            ? 'Unknown article'
            : order.article,
    }));
    renderGanttRoute({ group: 'status' }, sourceOf({ ...snapshot, productionOrders }), 'orders');
    const preview = await screen.findByRole('region', { name: /Round bar 36 C45/ });
    expect(preview.textContent).toContain('600 m');
    expect(rowOf('data-order', '1003').textContent).toContain('600 m');
    expect(rowOf('data-order', '1001').textContent).toContain('20-1001');
    expect(
      within(rowOf('data-order', '1004')).getByRole('cell', { name: '1\u00a0200' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Planned 6/ }).textContent).toBe('Planned 6 orders');
  });

  it('PL3 returns to the same customer group when an order supplies two customers', async () => {
    const router = renderGanttRoute({ group: 'customer' }, undefined, 'orders');
    const buttons = await screen.findAllByRole('button', { name: 'Preview order 1001' });
    expect(buttons).toHaveLength(2);
    const second = buttons[1];
    if (!second) throw new Error('Missing second customer group');
    await userEvent.click(second);
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        group: 'customer',
        order: 'po-1001',
        occurrence: 2,
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(document.activeElement === second).toBe(true);
    const shared = router.state.location.href;
    cleanup();
    renderPlanningAt(shared);
    await screen.findByRole('region', { name: 'Bracket L 20-1001' });
    const restored = screen.getAllByRole('button', { name: 'Preview order 1001' });
    expect(restored.map((button) => button.getAttribute('aria-current'))).toEqual([null, 'true']);
  });

  it('PL1 opens the linked order and ignores a malformed occurrence without dropping the sort', async () => {
    const router = renderGanttRoute(
      { order: 'po-1004', occurrence: 'bad', sort: 'order' },
      undefined,
      'orders',
    );
    await screen.findByRole('region', { name: 'Hub 12 20-1004' });
    expect(orderRows()[0]).toBe('1001');
    await userEvent.click(screen.getByRole('button', { name: 'Preview order 1001' }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ order: 'po-1001', sort: 'order' }),
    );
    router.history.back();
    await screen.findByRole('region', { name: 'Hub 12 20-1004' });
  });

  it('PL1 finds a translated article by name and shows its full code in both views', async () => {
    const snapshot = g1Snapshot();
    const source = sourceOf({
      ...snapshot,
      productionOrders: snapshot.productionOrders.map((order) =>
        order.number === '1001'
          ? {
              ...order,
              article: 'BR-140-SS-316L-R02',
              articleName: { text: 'Fäste', locale: 'sv' },
            }
          : order,
      ),
    });
    renderGanttRoute({ q: 'fäste' }, source, 'orders');
    const heading = await screen.findByRole('heading', { name: 'Fäste BR-140-SS-316L-R02' });
    const table = screen.getByRole('table', { name: 'Production orders' });
    expect(orderRows()).toEqual(['1001']);
    expect(within(table).getByRole('cell', { name: 'Fäste BR-140-SS-316L-R02' })).toBeTruthy();
    expect(within(heading).getByText('Fäste').lang).toBe('sv');
  });

  it('PL1 previews the article and returns focus to the selected order without navigating', async () => {
    const router = renderGanttRoute({}, undefined, 'orders');
    const details = await screen.findByRole('region', { name: 'Gear blank 32 20-1003' });
    expect(details.textContent).toContain('600 pcs');
    expect(details.textContent).toContain('Late 15 h 15 min');
    await userEvent.click(screen.getByRole('button', { name: 'Hide details' }));
    expect(screen.queryByRole('region', { name: 'Gear blank 32 20-1003' })).toBeNull();
    const preview = screen.getByRole('button', { name: 'Preview order 1001' });
    await userEvent.click(preview);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Bracket L 20-1001' }));
    expect(preview.getAttribute('aria-current')).toBe('true');
    expect(rowOf('data-order', '1001').textContent).toContain('Current');
    await userEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(document.activeElement).toBe(preview);
    expect(screen.getByRole('button', { name: 'Show details' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    await userEvent.click(preview);
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(preview);
    expect(screen.getByRole('button', { name: 'Show details' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(router.state.location.pathname).toBe('/plant-a/planning/orders');
  });

  it('PL1 lists the orders by deadline, then priority, with their customers, status and the planning actions', async () => {
    renderGanttRoute({}, undefined, 'orders');
    const table = await screen.findByRole('table', { name: 'Production orders' });

    expect(orderRows()).toEqual(['1003', '1002', '1001', '1004', '1005', '1006']);
    expect(statusLine()).toBe('6 production orders, 1 late. Sorted by deadline, then priority.');
    const zone =
      Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Stockholm' ? '' : ' CET';
    expect(screen.getByText(`Example import: 2026-11-02 06:40${zone}`)).toBeTruthy();
    expect(screen.getByText(`Example G1 · 2026-11-02 09:40${zone}`)).toBeTruthy();
    expect(
      within(table).getByRole('columnheader', { name: 'Deadline' }).getAttribute('aria-sort'),
    ).toBe('ascending');
    const row1001 = rowOf('data-order', '1001');
    expect(row1001.textContent).toContain('Hallberg Verkstad AB, Svea Komponent AB');
    expect(row1001.textContent).toContain('2026-11-06 15:00');
    expect(row1001.textContent).toContain('2026-11-05 10:45');
    expect(within(row1001).getByRole('link', { name: '1001' }).getAttribute('href')).toBe(
      '/plant-a/planning/orders/po-1001',
    );
    expect(within(row1001).getByRole('link', { name: 'Open on Gantt' }).getAttribute('href')).toBe(
      '/plant-a/planning/order-gantt?zoom=week&from=2026-11-03&order=po-1001',
    );
    expect(rowOf('data-order', '1004').textContent).toContain('Stock order');
    expect(rowOf('data-order', '1004').textContent).toContain('1\u00a0200 pcs');
    expect(rowOf('data-order', '1003').textContent).toContain('Late 15 h 15 min');
    expect(screen.getByRole('link', { name: 'New production order' }).getAttribute('href')).toBe(
      '/plant-a/planning/orders/new',
    );
    expect(screen.getByText('Orders created here stay in this browser tab.')).toBeTruthy();

    await userEvent.click(within(row1001).getByRole('button', { name: 'Actions for order 1001' }));
    expect(screen.getByRole('menuitem', { name: 'Open order' }).getAttribute('href')).toBe(
      '/plant-a/planning/orders/po-1001',
    );
    expect(screen.getByRole('menuitem', { name: 'Show on board' }).getAttribute('href')).toBe(
      '/plant-a/planning/board?zoom=week&from=2026-11-03&order=po-1001',
    );
  });

  it('PL1 Late only, a filter with its chip, Clear filters and the search live in the URL', async () => {
    const router = renderGanttRoute({}, undefined, 'orders');
    await screen.findByRole('table', { name: 'Production orders' });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
    await waitFor(() => expect(orderRows()).toEqual(['1003']));
    expect(router.state.location.search).toEqual({ late: 1 });
    expect(statusLine()).toBe(
      '1 production order, 1 late, late only. Sorted by deadline, then priority.',
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
    await waitFor(() => expect(orderRows()).toHaveLength(6));

    await userEvent.click(filterButton('Article'));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Bracket L/ }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(orderRows()).toContain('1001'));
    expect(orderRows().every((number) => ['1001', '1005'].includes(number))).toBe(true);
    expect(router.state.location.search).toEqual({ article: 'Bracket L' });
    expect(screen.getByText('Article:')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Article, 1 selected' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(orderRows()).toHaveLength(6));
    expect(router.state.location.search).toEqual({});

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search production orders' }),
      'Hub',
    );
    await waitFor(() => expect(orderRows()).toEqual(['1004']));
    expect(router.state.location.search).toEqual({ q: 'Hub' });
  });

  it('PL3 Group by article groups the rows under headers with their counts and quantities, and a group collapses', async () => {
    const router = renderGanttRoute({}, undefined, 'orders');
    await screen.findByRole('table', { name: 'Production orders' });

    await userEvent.click(screen.getByRole('button', { name: 'Group by' }));
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Article' }));
    // The menu stays open after a choice, and a press outside it only closes it, as in a browser.
    await userEvent.keyboard('{Escape}');

    // G1 has two Bracket L orders of 600 pcs each.
    const group = await screen.findByRole('button', { name: /^Bracket L/ });
    expect(group.textContent).toBe('Bracket L 2 orders, 1\u00a0200 pcs');
    expect(router.state.location.search).toEqual({ group: 'article' });
    expect(screen.getByRole('button', { name: 'Group by: Article' })).toBeTruthy();
    expect(statusLine()).toContain('groups sorted by article');

    await userEvent.click(group);
    await waitFor(() => expect(orderRows()).not.toContain('1001'));
    expect(group.getAttribute('aria-expanded')).toBe('false');
  });

  it('PL1 a sortable header sorts the rows and goes to the URL', async () => {
    const router = renderGanttRoute({}, undefined, 'orders');
    const table = await screen.findByRole('table', { name: 'Production orders' });

    await userEvent.click(within(table).getByRole('button', { name: 'Order' }));

    await waitFor(() => expect(orderRows().slice(0, 4)).toEqual(['1001', '1002', '1003', '1004']));
    expect(router.state.location.search).toEqual({ sort: 'order' });
    expect(statusLine()).toContain('Sorted by order, ascending.');
  });

  it('LI3 a picked value that no row has keeps its name in the chip and its checked item in the menu', async () => {
    // Hallberg Verkstad AB orders nothing late, so Late only leaves no row with the picked customer.
    renderGanttRoute({ customer: 'K-1042', late: 1 }, undefined, 'orders');
    await screen.findByRole('heading', {
      level: 2,
      name: 'No production orders match these filters',
    });

    expect(screen.getByText('Customer:').parentElement?.textContent).toBe(
      'Customer: Hallberg Verkstad AB 0',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Customer, 1 selected' }));
    const item = screen.getByRole('menuitemcheckbox', { name: /^Hallberg Verkstad AB/ });
    expect(item.getAttribute('aria-checked')).toBe('true');
  });
});

describe('the customers of the production orders list (design #728)', () => {
  it('#728 PL1 keeps each sample customer link in Planning, and names a stock order', async () => {
    renderGanttRoute({}, undefined, 'orders');
    await screen.findByRole('table', { name: 'Production orders' });

    const shared = rowOf('data-order', '1001');
    expect(
      within(shared)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href')?.includes('/customer-orders?customer='))
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Hallberg Verkstad AB', '/plant-a/planning/customer-orders?customer=K-1042'],
      ['Svea Komponent AB', '/plant-a/planning/customer-orders?customer=K-1107'],
    ]);
    expect(rowOf('data-order', '1004').textContent).toContain('Stock order');
  });
});

describe('the customer orders list (plan 07; design #687, CO1 and CO2)', () => {
  it('CO1 lists one row per customer order line by wanted date, with the order that supplies it', async () => {
    renderGanttRoute({}, undefined, 'customerOrders');
    await screen.findByRole('table', { name: 'Customer order lines' });

    expect(lineRows()).toEqual([
      '40208-1',
      '40214-1',
      '40211-1',
      '40219-1',
      '40216-1',
      '40223-1',
      '40211-2',
    ]);
    expect(statusLine()).toBe(
      '7 customer order lines, 1 supplied by a late order, 1 without a production order. Sorted by wanted date.',
    );
    const supplied = rowOf('data-line', '40211-1');
    expect(supplied.textContent).toContain('Hallberg Verkstad AB');
    expect(supplied.textContent).toContain('PO-88412');
    expect(supplied.textContent).toContain('400 pcs');
    expect(supplied.textContent).toContain('Fri 6 Nov');
    expect(within(supplied).getByRole('link', { name: 'Order 1001' }).getAttribute('href')).toBe(
      '/plant-a/planning/orders/po-1001',
    );
    expect(supplied.textContent).toContain('Planned');
    expect(supplied.textContent).toContain('deadline Fri 6 Nov');
    expect(within(supplied).getByRole('link', { name: 'Open on Gantt' }).getAttribute('href')).toBe(
      '/plant-a/planning/order-gantt?zoom=week&from=2026-11-03&order=po-1001',
    );
    const late = rowOf('data-line', '40208-1');
    expect(late.textContent).toContain('Late 15 h 15 min');
    const none = rowOf('data-line', '40211-2');
    expect(none.textContent).toContain('Not supplied');
    expect(none.textContent).toContain('No production order yet');
    expect(
      within(none)
        .getByRole('link', { name: 'New order for customer order 40211 line 2' })
        .getAttribute('href'),
    ).toBe('/plant-a/planning/orders/new?line=40211-2');
  });

  it('CO1 Late only keeps the lines of late orders, and the Status filter offers Not supplied', async () => {
    const router = renderGanttRoute({}, undefined, 'customerOrders');
    await screen.findByRole('table', { name: 'Customer order lines' });

    await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
    await waitFor(() => expect(lineRows()).toEqual(['40208-1']));
    expect(router.state.location.search).toEqual({ late: 1 });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));

    await userEvent.click(filterButton('Status'));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Not supplied/ }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(lineRows()).toHaveLength(1));
    expect(lineRows()).toContain('40211-2');
    expect(router.state.location.search).toEqual({ status: 'none' });
  });

  it('#728 CO1 leads from a line to its customer order and the sample customer’s lines', async () => {
    renderGanttRoute({}, undefined, 'customerOrders');
    await screen.findByRole('table', { name: 'Customer order lines' });

    const supplied = rowOf('data-line', '40211-1');
    expect(within(supplied).getByRole('link', { name: '40211' }).getAttribute('href')).toBe(
      '/plant-a/planning/customer-orders/40211',
    );
    expect(
      within(supplied).getByRole('link', { name: 'Hallberg Verkstad AB' }).getAttribute('href'),
    ).toBe('/plant-a/planning/customer-orders?customer=K-1042');
  });

  it('CO1 the search finds a line by its customer order, its reference, its customer or its article', async () => {
    renderGanttRoute({}, undefined, 'customerOrders');
    await screen.findByRole('table', { name: 'Customer order lines' });

    await userEvent.type(
      screen.getByRole('searchbox', { name: 'Search customer orders' }),
      'LM-2026',
    );
    await waitFor(() => expect(lineRows()).toEqual(['40214-1', '40216-1']));
  });
});
