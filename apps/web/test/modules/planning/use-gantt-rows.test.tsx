// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type GanttOrder,
  type GanttPageRequest,
  type GanttRowsPage,
  g1DataSource,
  ganttPageSize,
} from '../../../src/modules/planning/gantt-data.ts';
import { PlanningRefusal } from '../../../src/modules/planning/planning-preview.ts';
import { type LoadRows, useGanttRows } from '../../../src/modules/planning/use-gantt-rows.ts';

afterEach(cleanup);

/**
 * A row list of a number of orders made from G1's first order, paged as a Relay connection, that
 * counts its page loads and fails the pages the test names.
 */
async function pagedRows(
  count: number,
  fail: (after: string | undefined) => Error | undefined,
  prefix = 'po',
) {
  const g1 = await g1DataSource.loadRows({}, { first: ganttPageSize });
  const template = g1.orders[0] as GanttOrder;
  const orders = Array.from({ length: count }, (_, index) => ({
    ...template,
    id: `${prefix}-${index}`,
    number: String(10_000 + index),
    jobOrders: [],
  }));
  const pages: (string | undefined)[] = [];
  const load: LoadRows = async (page: GanttPageRequest): Promise<GanttRowsPage> => {
    const after = 'first' in page ? page.after : undefined;
    pages.push(after);
    const error = fail(after);
    if (error !== undefined) throw error;
    const start = after === undefined ? 0 : Number(after) + 1;
    const end = Math.min(count, start + ganttPageSize);
    return {
      frame: g1.frame,
      orders: orders.slice(start, end),
      pageInfo: {
        hasNextPage: end < count,
        hasPreviousPage: start > 0,
        startCursor: String(start),
        endCursor: String(end - 1),
      },
      totalCount: count,
    };
  };
  return { load, pages };
}

describe('ADR0089 useGanttRows (the row list by page)', () => {
  it('#1116 settles a failed retry after a refused reload and lets the planner retry again', async () => {
    const first = await pagedRows(2, () => undefined);
    const offline = new Error('Offline');
    const errors = [new PlanningRefusal('planning.gantt.too_many_orders'), offline];
    const second = await pagedRows(1, () => errors.shift(), 'replacement');
    const view = renderHook((load: LoadRows) => useGanttRows({ load, all: true }), {
      initialProps: first.load,
    });
    await waitFor(() => expect(view.result.current.next).toBe('done'));
    view.rerender(second.load);
    await waitFor(() => expect(view.result.current.status).toBe('refused'));
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.status).toBe('failed'));
    expect(view.result.current.error).toBe(offline);
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.next).toBe('done'));
    expect(view.result.current.orders.map((o) => o.id)).toEqual(['replacement-0']);
  });
  it('shows the first board page then publishes the remaining rows together, including after retry', async () => {
    let offline = true;
    const source = await pagedRows(350, (after) =>
      offline && after === '199' ? new Error('Offline') : undefined,
    );
    const { result } = renderHook(() =>
      useGanttRows({ load: source.load, all: true, batchRemaining: true }),
    );
    await waitFor(() => expect(result.current.next).toBe('failed'));
    expect(result.current.orders).toHaveLength(100);
    offline = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.next).toBe('done'));
    expect(result.current.orders).toHaveLength(350);
    expect(source.pages).toEqual([undefined, '99', '199', '199', '299']);
  });
  it('stops at a repeated page cursor and retries from the last good page', async () => {
    const source = await pagedRows(250, () => undefined);
    let repeat = true;
    const load: LoadRows = async (page) => {
      const answer = await source.load(page);
      if (!repeat || !('after' in page) || page.after !== '99') return answer;
      repeat = false;
      return { ...answer, pageInfo: { ...answer.pageInfo, endCursor: page.after } };
    };
    const { result } = renderHook(() => useGanttRows({ load, all: true }));
    await waitFor(() => expect(result.current.next).toBe('failed'));
    expect(result.current.orders).toHaveLength(100);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.next).toBe('done'));
    expect(result.current.orders).toHaveLength(250);
    expect(source.pages).toEqual([undefined, '99', '99', '199']);
  });
  it('keeps the previous rows through a failed second page of a refresh and retries that page', async () => {
    const first = await pagedRows(250, () => undefined);
    let fail = true;
    const second = await pagedRows(
      230,
      (after) => (fail && after === '99' ? new Error('Offline') : undefined),
      'replacement',
    );
    const view = renderHook((load: LoadRows) => useGanttRows({ load, all: true }), {
      initialProps: first.load,
    });
    await waitFor(() => expect(view.result.current.next).toBe('done'));
    const previous = view.result.current.orders;
    view.rerender(second.load);
    expect(view.result.current.refreshing).toBe(true);
    await waitFor(() => expect(view.result.current.next).toBe('failed'));
    expect(view.result.current.refreshing).toBe(true);
    expect(view.result.current.orders).toBe(previous);
    expect(view.result.current.totalCount).toBe(250);
    fail = false;
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.next).toBe('done'));
    expect(view.result.current.orders.map((order) => order.id)).toEqual(
      Array.from({ length: 230 }, (_, index) => `replacement-${index}`),
    );
    expect(view.result.current.totalCount).toBe(230);
    expect(view.result.current.refreshing).toBe(false);
    expect(second.pages).toEqual([undefined, '99', '99', '199']);
  });
  it('continues after the last page when workload opens and keeps each order once when it closes', async () => {
    const { load, pages } = await pagedRows(250, () => undefined);
    const view = renderHook((all: boolean) => useGanttRows({ load, all }), { initialProps: false });
    await waitFor(() => expect(view.result.current.orders).toHaveLength(100));
    act(() => view.result.current.loadNext());
    await waitFor(() => expect(view.result.current.orders).toHaveLength(200));
    view.rerender(true);
    await waitFor(() => expect(view.result.current.next).toBe('done'));
    view.rerender(false);
    expect(pages).toEqual([undefined, '99', '199']);
    expect(view.result.current.orders.map((order) => order.id)).toEqual(
      Array.from({ length: 250 }, (_, index) => `po-${index}`),
    );
  });
  it('ADR0089 loads the first page of 100 orders, and the next one when asked', async () => {
    const { load, pages } = await pagedRows(500, () => undefined);
    const { result } = renderHook(() => useGanttRows({ load }));

    await waitFor(() => expect(result.current.orders).toHaveLength(100));
    expect(result.current.totalCount).toBe(500);
    expect(result.current.next).toBe('idle');
    expect(pages).toEqual([undefined]);

    act(() => result.current.loadNext());
    await waitFor(() => expect(result.current.orders).toHaveLength(200));
    expect(pages).toEqual([undefined, '99']);
  });

  it('ADR0089 loads every page in order when the view needs them all, as the board does', async () => {
    const { load, pages } = await pagedRows(500, () => undefined);
    const { result } = renderHook(() => useGanttRows({ load, all: true }));

    await waitFor(() => expect(result.current.next).toBe('done'));
    expect(result.current.orders).toHaveLength(500);
    expect(pages).toEqual([undefined, '99', '199', '299', '399']);
  });

  it('ADR0089 marks a later page that fails as failed, keeps the pages before, and loads it again on Try again', async () => {
    let failing = true;
    const { load, pages } = await pagedRows(250, (after) =>
      failing && after === '99' ? new Error('The plan server did not answer') : undefined,
    );
    const { result } = renderHook(() => useGanttRows({ load }));
    await waitFor(() => expect(result.current.orders).toHaveLength(100));

    act(() => result.current.loadNext());
    await waitFor(() => expect(result.current.next).toBe('failed'));
    expect(result.current.orders).toHaveLength(100);

    failing = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.orders).toHaveLength(200));
    expect(pages).toEqual([undefined, '99', '99']);
  });

  it('ADR0089 says the row list is refused when the filter matches more orders than the Gantt shows, and Try again asks again', async () => {
    let refusing = true;
    const { load, pages } = await pagedRows(10, () =>
      refusing ? new PlanningRefusal('planning.gantt.too_many_orders') : undefined,
    );
    const { result } = renderHook(() => useGanttRows({ load }));

    await waitFor(() => expect(result.current.status).toBe('refused'));
    expect(result.current.orders).toEqual([]);

    refusing = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.orders).toHaveLength(10));
    expect(pages).toHaveLength(2);
  });

  it('ADR0089 loads again as many pages as were loaded when the source changes, as a reload does', async () => {
    const first = await pagedRows(500, () => undefined);
    const second = await pagedRows(500, () => undefined);
    const view = renderHook((props: { load: LoadRows }) => useGanttRows(props), {
      initialProps: { load: first.load },
    });
    await waitFor(() => expect(view.result.current.orders).toHaveLength(100));
    act(() => view.result.current.loadNext());
    await waitFor(() => expect(view.result.current.orders).toHaveLength(200));
    act(() => view.result.current.loadNext());
    await waitFor(() => expect(view.result.current.orders).toHaveLength(300));

    view.rerender({ load: second.load });

    await waitFor(() => expect(second.pages).toHaveLength(3));
    await waitFor(() => expect(view.result.current.next).toBe('idle'));
    expect(view.result.current.orders).toHaveLength(300);
  });

  it('ADR0089 keeps the rows shown when the first page of a reload fails, with Try again from the first page', async () => {
    const first = await pagedRows(30, () => undefined);
    let failing = true;
    const second = await pagedRows(20, () =>
      failing ? new Error('The plan server did not answer') : undefined,
    );
    const view = renderHook((props: { load: LoadRows }) => useGanttRows(props), {
      initialProps: { load: first.load },
    });
    await waitFor(() => expect(view.result.current.orders).toHaveLength(30));

    view.rerender({ load: second.load });
    await waitFor(() => expect(view.result.current.next).toBe('failed'));
    expect(view.result.current.status).toBe('ready');
    expect(view.result.current.orders).toHaveLength(30);

    failing = false;
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.orders).toHaveLength(20));
    expect(second.pages).toEqual([undefined, undefined]);
  });

  it('ADR0089 drops the rows shown when the reset key changes, as a page state the board previews does', async () => {
    const first = await pagedRows(30, () => undefined);
    const never: LoadRows = () => new Promise(() => {});
    const view = renderHook((props: { load: LoadRows; resetKey?: string }) => useGanttRows(props), {
      initialProps: { load: first.load } as { load: LoadRows; resetKey?: string },
    });
    await waitFor(() => expect(view.result.current.orders).toHaveLength(30));

    view.rerender({ load: never, resetKey: 'loading' });

    expect(view.result.current.status).toBe('loading');
    expect(view.result.current.orders).toEqual([]);
  });

  it('ADR0089 keeps the rows shown while the first page of a new source loads, as a reload after an order is entered does', async () => {
    const first = await pagedRows(30, () => undefined);
    let answer: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const second = await pagedRows(20, () => undefined);
    const slow: LoadRows = async (page) => {
      await waiting;
      return second.load(page);
    };
    const view = renderHook((props: { load: LoadRows }) => useGanttRows(props), {
      initialProps: { load: first.load },
    });
    await waitFor(() => expect(view.result.current.orders).toHaveLength(30));

    view.rerender({ load: slow });

    expect(view.result.current.status).toBe('ready');
    expect(view.result.current.orders).toHaveLength(30);
    answer();
    await waitFor(() => expect(view.result.current.orders).toHaveLength(20));
  });

  it('ADR0089 starts again from the first page when the source changes', async () => {
    const first = await pagedRows(150, () => undefined);
    const second = await pagedRows(30, () => undefined);
    const view = renderHook((props: { load: LoadRows }) => useGanttRows(props), {
      initialProps: { load: first.load },
    });
    await waitFor(() => expect(view.result.current.orders).toHaveLength(100));

    view.rerender({ load: second.load });

    await waitFor(() => expect(view.result.current.orders).toHaveLength(30));
    expect(view.result.current.next).toBe('done');
  });
});
