// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { afterEach, expect, it, vi } from 'vitest';
import {
  boardRefresh,
  frameRefresh,
  watchBoard,
} from '../../../src/modules/planning/board-refresh.ts';

it('#1108 releases the frame queue when starting the request throws', async () => {
  const refresh = frameRefresh();
  await expect(
    refresh(() => {
      throw new Error('Offline');
    }),
  ).rejects.toThrow('Offline');
  const retry = vi.fn(async () => {});
  await refresh(retry);
  expect(retry).toHaveBeenCalledOnce();
});

it.each([false, true])(
  '#1108 serializes frame reads and retains the latest invalidation after failure: %s',
  async (fails) => {
    const refresh = frameRefresh();
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const obsolete = vi.fn(async () => {});
    const latest = vi.fn(() => second.promise);
    const pending = refresh(() => first.promise);
    const queued = refresh(obsolete);
    const last = refresh(latest);
    expect(obsolete).not.toHaveBeenCalled();
    expect(latest).not.toHaveBeenCalled();
    if (fails) first.reject(new Error('Offline'));
    else first.resolve();
    await Promise.resolve();
    expect(latest).toHaveBeenCalledTimes(1);
    expect(obsolete).not.toHaveBeenCalled();
    second.resolve();
    await Promise.all([pending, queued, last]);
    await refresh(obsolete);
    expect(obsolete).toHaveBeenCalledTimes(1);
  },
);

import { readChanges } from '../../../src/modules/planning/use-board-refresh.ts';

it('#97 reloads once after a rejected cursor and polls from the replacement', async () => {
  vi.useFakeTimers();
  const query = vi
    .fn()
    .mockRejectedValueOnce(
      new CombinedGraphQLErrors({
        errors: [
          { message: 'Unknown cursor', extensions: { errorCode: 'planning.board.unknown_cursor' } },
        ],
      }),
    )
    .mockResolvedValue({
      data: { planningBoardChanges: { cursor: 'current', changedJobOrderIds: [] } },
    });
  const refresh = vi.fn();
  const stop = watchBoard(
    (after) => readChanges({ query } as unknown as Parameters<typeof readChanges>[0], after),
    () => ({ loaded: new Set(['job']), refresh }),
    'expired',
  );
  await vi.advanceTimersByTimeAsync(1300);
  stop();
  expect(query.mock.calls.map(([request]) => request.variables.after)).toEqual([
    'expired',
    null,
    'current',
  ]);
  expect(refresh.mock.calls).toEqual([[null, 'current']]);
});

it('aborts a stalled read and resumes polling from the last successful cursor', async () => {
  vi.useFakeTimers();
  const query = vi
    .fn()
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValue({
      data: { planningBoardChanges: { cursor: 'new', changedJobOrderIds: [] } },
    });
  const connected = vi.fn();
  const stop = watchBoard(
    (after) => readChanges({ query } as unknown as Parameters<typeof readChanges>[0], after),
    () => ({ loaded: new Set(), refresh: vi.fn() }),
    'saved',
    connected,
  );
  await vi.advanceTimersByTimeAsync(10000);
  expect(connected).toHaveBeenCalledWith(false);
  expect(query.mock.calls[0]?.[0].context.fetchOptions.signal.aborted).toBe(true);
  await vi.advanceTimersByTimeAsync(1300);
  expect(query.mock.calls[1]?.[0].variables.after).toBe('saved');
  expect(connected).toHaveBeenLastCalledWith(true);
  stop();
});

it('#95 waits for a fresh frame when an older poll supersedes the Save read', async () => {
  const delta = Promise.withResolvers<{ cursor: string; changedJobOrderIds: string[] }>();
  const frame = Promise.withResolvers<void>();
  const apply = vi.fn((ids: readonly string[] | null) =>
    ids === null ? frame.promise : undefined,
  );
  const board = boardRefresh('initial', () => delta.promise, apply);
  const finished = vi.fn();
  const saving = board.refresh().then(finished);
  board.publish(['other'], 'poll');
  await board.refresh();
  delta.resolve({ cursor: 'saved', changedJobOrderIds: ['saved-job'] });
  await vi.waitFor(() => expect(apply).toHaveBeenLastCalledWith(null));
  expect(finished).not.toHaveBeenCalled();
  expect(board.hasApplied('poll')).toBe(true);
  frame.resolve();
  await saving;
  expect(finished).toHaveBeenCalledOnce();
});

it('uses the last published cursor for local saves and refreshes everything on explicit reload', async () => {
  const apply = vi.fn();
  const read = vi
    .fn()
    .mockResolvedValueOnce({ cursor: 'saved', changedJobOrderIds: ['b'] })
    .mockResolvedValueOnce({ cursor: 'saved', changedJobOrderIds: [] });
  const board = boardRefresh('frame', read, apply);
  board.publish(['a'], 'first');
  await board.refresh();
  expect(read).not.toHaveBeenCalled();
  await board.refresh();
  expect(read).toHaveBeenCalledWith('first');
  await board.refresh();
  expect(read).toHaveBeenLastCalledWith('saved');
  expect(apply.mock.calls).toEqual([[['a']], [['b']], [null]]);
});

afterEach(() => {
  vi.useRealTimers();
});

it('#97 skips a polled revision already applied by Save but still reloads on expiry and reconnect', async () => {
  vi.useFakeTimers();
  const apply = vi.fn();
  const saved = { cursor: 'saved', changedJobOrderIds: ['a'] };
  const reconcileDraft = vi.fn();
  const board = boardRefresh('frame', async () => saved, apply);
  const expires = new Map([['a', Date.now() + 1500]]);
  const read = vi
    .fn()
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce({ cursor: 'saved', changedJobOrderIds: [] })
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce({ cursor: 'saved', changedJobOrderIds: [] })
    .mockResolvedValueOnce({ cursor: 'saved', changedJobOrderIds: null })
    .mockResolvedValue({ cursor: 'saved', changedJobOrderIds: [] });
  const stop = watchBoard(
    read,
    () => ({
      loaded: new Set(['a']),
      expires,
      hasApplied: board.hasApplied,
      reconcileDraft,
      refresh(ids, cursor) {
        board.publish(ids, cursor);
        void board.refresh();
      },
    }),
    'frame',
  );
  await board.refresh();
  await vi.advanceTimersByTimeAsync(1300);
  // The local read can include another planner's transfer, which only the draft reports.
  expect(reconcileDraft).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls).toEqual([[['a']]]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(apply.mock.calls).toEqual([[['a']], [['a']]]);
  await vi.advanceTimersByTimeAsync(3000);
  stop();
  expect(apply.mock.calls).toEqual([[['a']], [['a']], [null], [null]]);
  expect(reconcileDraft).toHaveBeenCalledTimes(4);
});

it('pauses edits on a failed cursor read and refreshes once on recovery even without new events', async () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const connected = vi.fn();
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error('Offline'))
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue({ cursor: 'next', changedJobOrderIds: [] });
  const stop = watchBoard(read, () => ({ loaded: new Set(), refresh }), 'saved', connected);
  await vi.advanceTimersByTimeAsync(1500);
  expect(connected.mock.calls).toEqual([[false]]);
  expect(refresh).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  expect(read).toHaveBeenNthCalledWith(3, 'saved');
  expect(connected.mock.calls).toEqual([[false], [true]]);
  expect(refresh).toHaveBeenCalledWith(null, 'next');
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it('catches a placement published between reading the frame and mounting the board', async () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const read = vi.fn(async (after?: string) => ({
    cursor: 'now',
    changedJobOrderIds: after === 'frame' ? ['placed'] : [],
  }));
  const stop = watchBoard(read, () => ({ loaded: new Set(['placed']), refresh }), 'frame');
  await vi.advanceTimersByTimeAsync(251);
  expect(refresh).toHaveBeenCalledWith(['placed'], 'now');
  await vi.advanceTimersByTimeAsync(1000);
  expect(read).toHaveBeenLastCalledWith('now');
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it('refreshes an expired reservation once even when the plant has no new events', async () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const loaded = new Set(['a']);
  const expires = new Map([['a', Date.now() + 1500]]);
  const stop = watchBoard(
    async () => ({ cursor: 'start', changedJobOrderIds: [] }),
    () => ({ loaded, refresh, expires }),
  );
  await vi.advanceTimersByTimeAsync(1400);
  expect(refresh).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000);
  expect(refresh).toHaveBeenCalledWith(['a'], 'start');
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

const outsideRange = {
  from: '2030-01-01T00:00:00Z',
  to: '2030-01-02T00:00:00Z',
  hasJob: () => false,
  hasOrder: () => false,
};

it('#1265 a local Save reads its job after 101 outside events across two pages', async () => {
  vi.useFakeTimers();
  const apply = vi.fn();
  const events = Array.from({ length: 101 }, (_, i) => `evicted-${i}`);
  const read = async (after = '0') => {
    const page = events.slice(Number(after), Number(after) + 100);
    return {
      cursor: String(Number(after) + page.length),
      changedJobOrderIds: page,
      outsideProductionOrderIds: page.includes('saved') ? null : ['outside'],
    };
  };
  const board = boardRefresh('0', read, apply);
  const stop = watchBoard(
    read,
    () => ({
      loaded: new Set(events),
      partial: true,
      range: outsideRange,
      advance: board.advance,
      refresh: apply,
    }),
    '0',
  );
  await vi.advanceTimersByTimeAsync(1251);
  stop();
  events.push('saved');
  await board.refresh();
  expect(apply.mock.calls).toEqual([[['saved']]]);
});

it.each(['before', 'after'])(
  '#1265 preserves a local read finishing %s an older outside poll settles',
  async (timing) => {
    vi.useFakeTimers();
    const apply = vi.fn();
    const saved = { cursor: 'saved', changedJobOrderIds: ['local'] };
    const pending = Promise.withResolvers<typeof saved>();
    const read = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce({
        cursor: 'later',
        changedJobOrderIds: ['another'],
      });
    const board = boardRefresh('frame', read, apply);
    const stop = watchBoard(
      async () => ({
        cursor: 'outside',
        changedJobOrderIds: ['old'],
        outsideProductionOrderIds: ['o'],
      }),
      () => ({
        loaded: new Set(['local']),
        partial: true,
        range: outsideRange,
        advance: board.advance,
        refresh: apply,
      }),
      'frame',
    );
    await vi.advanceTimersByTimeAsync(100);
    const local = board.refresh();
    if (timing === 'before') pending.resolve(saved);
    await vi.advanceTimersByTimeAsync(151);
    stop();
    if (timing === 'after') pending.resolve(saved);
    await local;
    await board.refresh();
    expect(apply.mock.calls).toEqual([[['local']], [['another']]]);
    expect(read).toHaveBeenLastCalledWith('saved');
  },
);

it.each(['between pages', 'after both pages', 'after Save'])(
  '#1265 a Save cannot miss event 201 when a 50-event local page finishes %s',
  async (timing) => {
    const pending = Promise.withResolvers<{ cursor: string; changedJobOrderIds: string[] }>();
    const jobs = Array.from({ length: 200 }, (_, i) => `evicted-${i}`);
    const read = vi.fn(async (after: string) => {
      if (after === 'anchor') return pending.promise;
      if (after === 'middle') return { cursor: 'earlier', changedJobOrderIds: jobs.slice(50, 150) };
      throw new Error('Unexpected cursor');
    });
    const apply = vi.fn();
    const board = boardRefresh('anchor', read, apply);
    const local = board.refresh();
    board.advance('anchor', 'zulu');
    const finish = async () => {
      pending.resolve({ cursor: 'middle', changedJobOrderIds: jobs.slice(0, 50) });
      await local;
      expect(board.hasApplied('middle')).toBe(true);
    };
    if (timing === 'between pages') await finish();
    board.advance('zulu', 'alpha');
    if (timing === 'after both pages') await finish();
    apply.mockClear();
    // The local Save is event 201. Reading one more page from 50 stops at 150.
    await board.refresh();
    expect(apply.mock.calls).toEqual([[null]]);
    expect(read).toHaveBeenCalledTimes(1);
    if (timing === 'after Save') await finish();
  },
);

it('#1265 reloads for a pending Save when polling passes its incomplete page', async () => {
  const jobs = Array.from({ length: 200 }, (_, i) => `evicted-${i}`);
  const saved = Promise.withResolvers<{ cursor: string; changedJobOrderIds: string[] }>();
  const read = vi
    .fn()
    .mockResolvedValueOnce({ cursor: 'middle', changedJobOrderIds: jobs.slice(0, 50) })
    .mockReturnValueOnce(saved.promise);
  const apply = vi.fn();
  const board = boardRefresh('anchor', read, apply);
  const local = board.refresh();
  board.advance('anchor', 'zulu');
  await local;
  apply.mockClear();
  const saving = board.refresh();
  expect(read).toHaveBeenLastCalledWith('middle');
  board.advance('zulu', 'alpha');
  // Save is event 201, but the page requested at 50 ends at 150.
  saved.resolve({ cursor: 'partial', changedJobOrderIds: jobs.slice(50, 150) });
  await saving;
  expect(apply).toHaveBeenCalledExactlyOnceWith(null);
});

it('#1265 resumes contiguous skipped pages after a delayed local read returns the first page', async () => {
  const pending = Promise.withResolvers<{ cursor: string; changedJobOrderIds: string[] }>();
  const read = vi
    .fn()
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({
      cursor: 'saved',
      changedJobOrderIds: ['local'],
    });
  const apply = vi.fn();
  const board = boardRefresh('frame', read, apply);
  const local = board.refresh();
  board.advance('frame', 'first');
  board.advance('first', 'second');
  pending.resolve({ cursor: 'first', changedJobOrderIds: ['old'] });
  await local;
  await board.refresh();
  expect(apply.mock.calls).toEqual([[['old']], [['local']]]);
  expect(read).toHaveBeenLastCalledWith('second');
});

it('#97 polls past outside orders and still refreshes a job entering the same range', async () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const reconcileDraft = vi.fn();
  const range = outsideRange;
  const read = vi
    .fn()
    .mockResolvedValueOnce({
      cursor: 'outside',
      changedJobOrderIds: ['j'],
      outsideProductionOrderIds: ['o'],
    })
    .mockResolvedValueOnce({
      cursor: 'inside',
      changedJobOrderIds: ['j'],
      outsideProductionOrderIds: null,
    });
  const stop = watchBoard(
    read,
    () => ({ loaded: new Set(), refresh, partial: true, range, reconcileDraft }),
    'frame',
  );
  await vi.advanceTimersByTimeAsync(1251);
  stop();
  expect(read).toHaveBeenLastCalledWith('outside', range);
  expect(refresh.mock.calls).toEqual([[['j'], 'inside']]);
  expect(reconcileDraft).toHaveBeenCalledTimes(2);
});

it.each(['job', 'order', 'loading', 'scroll', 'completed read'])(
  '#97 keeps the refresh for a known or uncertain %s',
  async (scenario) => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const initial = {
      from: '2030-01-01T00:00:00Z',
      to: '2030-01-02T00:00:00Z',
      hasJob: () => scenario === 'job',
      hasOrder: () => scenario === 'order',
    };
    let range: typeof initial | undefined = initial;
    const stop = watchBoard(
      async () => ({ cursor: 'next', changedJobOrderIds: ['j'], outsideProductionOrderIds: ['o'] }),
      () => ({ loaded: new Set(scenario === 'job' ? ['j'] : []), refresh, partial: true, range }),
      'frame',
    );
    await vi.advanceTimersByTimeAsync(100);
    if (scenario === 'loading') range = undefined;
    if (scenario === 'scroll') range = { ...initial, to: '2030-01-03T00:00:00Z' };
    if (scenario === 'completed read') range = { ...initial };
    await vi.advanceTimersByTimeAsync(151);
    stop();
    expect(refresh.mock.calls).toEqual([[['j'], 'next']]);
  },
);

it('refreshes a partial board when an unseen job could have entered its range', async () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const stop = watchBoard(
    async () => ({ cursor: 'next', changedJobOrderIds: ['incoming'] }),
    () => ({ loaded: new Set(['a']), refresh, partial: true }),
  );
  await vi.advanceTimersByTimeAsync(251);
  expect(refresh).toHaveBeenCalledWith(['incoming'], 'next');
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it('E07-S09 refreshes once for loaded jobs and skips unrelated jobs, even across a retry', async () => {
  vi.useFakeTimers();
  const refresh = vi.fn();
  const loaded = new Set(['a']);
  const read = vi
    .fn()
    .mockResolvedValueOnce({ cursor: 'first', changedJobOrderIds: [] })
    .mockResolvedValueOnce({ cursor: 'second', changedJobOrderIds: ['b'] })
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ cursor: 'third', changedJobOrderIds: ['b', 'c'] })
    .mockResolvedValueOnce({ cursor: 'fourth', changedJobOrderIds: null });
  const stop = watchBoard(read, () => ({ loaded, refresh }));
  await vi.advanceTimersByTimeAsync(2000);
  expect(read).toHaveBeenLastCalledWith('second');
  expect(refresh).not.toHaveBeenCalled();
  loaded.add('b');
  await vi.advanceTimersByTimeAsync(1249);
  expect(read).toHaveBeenLastCalledWith('second');
  expect(refresh).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(refresh).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(2);
  stop();
  await vi.advanceTimersByTimeAsync(5000);
  expect(read).toHaveBeenCalledTimes(5);
});
