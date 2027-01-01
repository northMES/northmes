// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type GanttFixture, g1 } from '@northmes/planning-domain';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type GanttDataSource,
  type GanttPageRequest,
  snapshotSource,
} from '../../../src/modules/planning/gantt-data.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { PlanningRefusal } from '../../../src/modules/planning/planning-preview.ts';
import { findGantt, planningHref, renderGanttRoute, renderPlanningAt } from './gantt-fixtures.tsx';

afterEach(cleanup);

/** G1's orders copied until there are a number of them, each copy with its own numbers and ids. */
function ordersSnapshot(count: number) {
  const copies = Math.ceil(count / g1.productionOrders.length);
  const orders = Array.from({ length: copies }, (_, index) =>
    g1.productionOrders.map((order) => ({
      ...order,
      number: `${order.number}-${index}`,
      jobOrders: order.jobOrders.map((row) => ({ ...row, id: `${row.id}-${index}` })),
    })),
  )
    .flat()
    .slice(0, count);
  return g1Snapshot({ ...g1, productionOrders: orders } as GanttFixture);
}

/** A source over a snapshot that counts its page loads and fails the pages the test names. */
function countingRows(
  count: number,
  fail: (page: GanttPageRequest) => Error | undefined = () => undefined,
) {
  const snapshot = ordersSnapshot(count);
  const base = snapshotSource(async () => snapshot);
  const pages: GanttPageRequest[] = [];
  const source: GanttDataSource = {
    ...base,
    loadRows: async (filter, page, options) => {
      pages.push(page);
      const error = fail(page);
      if (error !== undefined) throw error;
      return base.loadRows(filter, page, options);
    },
  };
  return { source, pages };
}

const mounted = (gantt: HTMLElement) => gantt.querySelectorAll<HTMLElement>('[data-row-id]');

/** Gives the grid a view whose bottom lies within a view of the rows' end, as near the end. */
function nearTheEnd(gantt: HTMLElement) {
  for (const [key, value] of Object.entries({ clientHeight: 600, scrollHeight: 900 })) {
    Object.defineProperty(gantt, key, { value, configurable: true });
  }
  fireEvent.scroll(gantt);
}

describe('ADR0089 the row list of the order Gantt by page (M-101)', () => {
  it('DR7 shows each linked order once below its loaded parent with the parent number', async () => {
    const snapshot = ordersSnapshot(3);
    const [leaf, middle, root] = snapshot.productionOrders;
    if (!root || !middle || !leaf) throw new Error('Expected three orders');
    const productionOrders = [
      { ...leaf, parentOrder: { id: middle.id, number: middle.number } },
      { ...middle, parentOrder: { id: root.id, number: root.number } },
      root,
    ];
    renderGanttRoute(
      { zoom: 'week', from: '2026-11-02' },
      snapshotSource(async () => ({ ...snapshot, productionOrders })),
    );
    const gantt = await findGantt();
    await screen.findByText(`child of ${middle.number}`);
    expect(
      Array.from(mounted(gantt), (row) => row.dataset.rowId).filter((id) =>
        productionOrders.some((o) => o.id === id),
      ),
    ).toEqual([root.id, middle.id, leaf.id]);
    const user = userEvent.setup();
    const sort = screen.getByRole('button', { name: 'Name' });
    const orderIds = () =>
      Array.from(mounted(gantt))
        .filter((row) => row.dataset.rowKind !== 'jobOrder')
        .map((row) => (row.dataset.rowKind === 'reference' ? row.textContent : row.dataset.rowId));
    await user.click(sort);
    expect(orderIds()).toEqual([
      `Go to order ${leaf.number}`,
      `Go to order ${middle.number}`,
      root.id,
      middle.id,
      leaf.id,
    ]);
    const reference = screen.getByRole('button', { name: `Go to order ${leaf.number}` });
    const row = reference.closest('[role="row"]') as HTMLElement;
    row.focus();
    await user.keyboard('{Enter}');
    expect(document.activeElement?.getAttribute('data-row-id')).toBe(leaf.id);
    await user.click(sort);
    expect(orderIds()).toEqual([
      root.id,
      middle.id,
      leaf.id,
      `Go to order ${middle.number}`,
      `Go to order ${leaf.number}`,
    ]);
    await user.click(reference);
    expect(document.activeElement?.getAttribute('data-row-id')).toBe(leaf.id);
    await user.type(screen.getByRole('searchbox', { name: 'Filter orders' }), leaf.number);
    await waitFor(() => expect(orderIds()).toEqual([leaf.id]));
    screen.getByText(`child of ${middle.number}`);
  });
  it('DR7 keeps the actual child when its parent is outside the loaded page', async () => {
    const snapshot = ordersSnapshot(1);
    const productionOrders = snapshot.productionOrders.map((o) => ({
      ...o,
      parentOrder: { id: 'absent', number: 'REMOTE' },
    }));
    renderGanttRoute(
      { zoom: 'week', from: '2026-11-02' },
      snapshotSource(async () => ({ ...snapshot, productionOrders })),
    );
    const gantt = await findGantt();
    await screen.findByText('child of REMOTE');
    expect(screen.queryByRole('button', { name: /Go to order/ })).toBeNull();
    expect(gantt.querySelector('[data-row-kind="order"]')?.getAttribute('data-row-id')).toBe(
      productionOrders[0]?.id,
    );
  });
  it('#897 keeps the focused row mounted and moves focus to the last loaded row on End', async () => {
    const { source } = countingRows(500);
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, source);
    const gantt = await findGantt();

    const first = mounted(gantt)[0];
    if (!first) throw new Error('Expected the first order');
    expect(mounted(gantt).length).toBeLessThan(50);
    first.focus();
    gantt.scrollTop = 5000;
    fireEvent.scroll(gantt);
    await waitFor(() => expect(gantt.querySelector('[aria-rowindex="127"]')).not.toBeNull());
    expect(document.activeElement).toBe(first);
    expect(gantt.querySelector('[aria-rowindex="5"]')).toBeNull();
    fireEvent.keyDown(first, { key: 'End' });
    await waitFor(() =>
      expect(Number(document.activeElement?.getAttribute('aria-rowindex'))).toBeGreaterThan(200),
    );
  });

  it('#897 keeps the focused block mounted as other rows scroll away', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02', volume: 'pilot' });
    const gantt = await findGantt();
    const block = gantt.querySelector<HTMLElement>('[data-block]');
    if (!block) throw new Error('Missing first block');
    block.focus();
    gantt.scrollTop = 5000;
    fireEvent.scroll(gantt);
    await waitFor(() => expect(gantt.querySelector('[aria-rowindex="127"]')).not.toBeNull());
    expect(document.activeElement === block).toBe(true);
  });

  it('ADR0089 loads the first page of 100 orders of 500, says how many are loaded, and loads the next as the view nears the end', async () => {
    const { source, pages } = countingRows(500);
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, source);
    const gantt = await findGantt();
    expect(pages).toHaveLength(1);
    expect(gantt.getAttribute('aria-rowcount')).toBe('-1');
    expect(gantt.querySelector('[data-more-rows]')?.textContent).toBe(
      '100 of 500 orders loaded. Scroll down for more.',
    );

    nearTheEnd(gantt);

    await waitFor(() => expect(pages.length).toBeGreaterThanOrEqual(2));
    expect(pages[1]).toEqual({ first: 100, after: '99' });
  }, 60_000);

  it('retries the unfiltered orders needed for move checks without clearing the search', async () => {
    let failing = true;
    const { source, pages } = countingRows(150, (page) =>
      failing && 'after' in page && page.after === '99' ? new Error('Offline') : undefined,
    );
    renderGanttRoute({ zoom: 'week', from: '2026-11-02', q: '1001-0' }, source);
    const gantt = await findGantt();
    const retry = await screen.findByRole('button', { name: 'Retry all orders' });
    const message = 'Could not load all orders for move checks and workload.';
    await screen.findByText(message, { selector: '#announcer-assertive' });
    expect(retry.parentElement?.textContent).toContain(message);
    failing = false;
    retry.focus();
    await userEvent.keyboard('{Enter}');
    expect(document.activeElement === screen.getByDisplayValue('1001-0')).toBe(true);
    const block = gantt.querySelector<HTMLElement>('[data-block]');
    if (!block) throw new Error('Missing matching job');
    block.focus();
    fireEvent.keyDown(block, { key: 'm' });
    await waitFor(() => expect(block.getAttribute('data-move-mode')).toBe('true'));
    fireEvent.keyDown(block, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Retry all orders' })).toBeNull();
    expect(document.getElementById('announcer-assertive')?.textContent).toBe('');
    expect(pages.filter((page) => 'after' in page && page.after === '99')).toHaveLength(2);
    expect(screen.getByDisplayValue('1001-0')).toBeDefined();
  });

  it('ADR0089 shows a page that fails as an error row with Try again, and loads it again', async () => {
    let failing = true;
    const { source } = countingRows(150, (page) =>
      failing && 'first' in page && page.after !== undefined
        ? new Error('The plan server did not answer')
        : undefined,
    );
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, source);
    const gantt = await findGantt();
    expect(gantt.querySelector('[data-more-rows]')?.textContent).toContain('100 of 150');

    nearTheEnd(gantt);
    await waitFor(() =>
      expect(gantt.querySelector('[data-more-rows="failed"]')?.textContent).toContain(
        'Orders could not be loaded: 100 of 150 loaded.',
      ),
    );

    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again: orders' }));
    await waitFor(() => expect(gantt.getAttribute('aria-rowcount')).toBe('401'));
    expect(gantt.querySelector('[data-more-rows]')).toBeNull();
    expect(gantt.getAttribute('aria-rowcount')).not.toBe('-1');
  }, 60_000);

  it('ADR0089 says to narrow the filter when the row list holds more orders than the Gantt shows', async () => {
    const { source, pages } = countingRows(
      10,
      () => new PlanningRefusal('planning.gantt.too_many_orders'),
    );
    renderPlanningAt(
      planningHref('gantt', { zoom: 'week', from: '2026-11-02' }),
      source,
      undefined,
      undefined,
      undefined,
      undefined,
      { dateFormat: 'iso', hourCycle: 'h23', numberFormat: 'pointComma' },
    );

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Too many orders for the Gantt' }),
    ).toBeTruthy();
    expect(screen.getByText('More than 1.250 orders match. Narrow the filter.')).toBeTruthy();
    const asked = pages.length;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(pages.length).toBe(asked + 1));
  });
});
