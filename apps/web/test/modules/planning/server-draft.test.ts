// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { expect, it, vi } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { applyDraft, moveInDraft } from '../../../src/modules/planning/gantt-draft.ts';
import { createServerDraft } from '../../../src/modules/planning/server-draft.ts';

const g1 = g1Snapshot();
const plan = {
  ...g1,
  equipment: g1.equipment.map((machine) => ({ ...machine, id: `id-${machine.code}` })),
  productionOrders: g1.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((job) => ({
      ...job,
      version: 17,
      tools:
        job.id === 'jo-1003-10'
          ? [{ toolId: 'tool-8', code: 'T8', name: 'Die', piecesPerCycle: null }]
          : [],
    })),
  })),
};
const row = {
  __typename: 'DraftChange' as const,
  jobOrderId: 'jo-1003-10',
  displayNumber: '1003.10',
  productionOrderId: 'po-1003',
  baseVersion: 12,
  toolId: 'tool-8',
  equipmentId: plan.equipment[0]?.id ?? '',
  status: 'OK',
  plannedRunS: 6600,
  plannedSetupS: 600,
  setupStartAt: '2026-11-04T08:00:00.000Z',
  runStartAt: '2026-11-04T08:10:00.000Z',
  endAt: '2026-11-04T10:00:00.000Z',
  expiresAt: null,
  holderId: null,
  heldByOther: false,
  holderIsMe: false,
  takenAt: null,
  operationLocked: false,
  changedByName: null,
  holderName: null,
};
const restored = { __typename: 'ScheduleDraft' as const, version: 3, changes: [row], splits: [] };

it('keeps the first tool correction through a refused Save while the second job still needs a tool', async () => {
  const other = {
    ...row,
    jobOrderId: 'jo-1001-10',
    productionOrderId: 'po-1001',
    toolId: 'removed-2',
  };
  const first = { ...row, toolId: 'removed-1' };
  const writes: { version: number; moves: string }[] = [];
  const commits: number[] = [];
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [first, other] }),
    replace: async (input) => {
      writes.push(input);
      return {
        ...restored,
        version: input.version + 1,
        changes: [
          { ...first, toolId: null },
          writes.length === 1 ? other : { ...other, toolId: null },
        ],
      };
    },
    commit: async ({ version }) => {
      commits.push(version);
      if (version === 4)
        throw new CombinedGraphQLErrors({
          errors: [
            {
              message: 'Tool unavailable',
              extensions: {
                errorCode: 'planning.schedule_conflict',
                details: {
                  conflicts: [
                    { jobOrderId: other.jobOrderId, reason: 'planning.job_order.tool_unavailable' },
                  ],
                },
              },
            },
          ],
        });
      return { version: 6 };
    },
  });
  await session.load();
  async function clearTool(jobOrderId: string) {
    const { draft } = moveInDraft(
      plan,
      session.view(plan),
      {
        jobOrderId,
        toolId: null,
        equipment: 'CNC1',
        setupStartMs: Date.parse(row.setupStartAt),
      },
      { cascade: false },
    );
    await session.set(draft, plan);
  }
  await clearTool(first.jobOrderId);
  expect(await session.save()).toBe(false);
  await clearTool(other.jobOrderId);
  expect(writes.map(({ version, moves }) => [version, JSON.parse(moves)])).toMatchObject([
    [
      3,
      [
        { jobOrderId: first.jobOrderId, toolId: null },
        { jobOrderId: other.jobOrderId, toolId: 'removed-2' },
      ],
    ],
    [
      4,
      [
        { jobOrderId: first.jobOrderId, toolId: null },
        { jobOrderId: other.jobOrderId, toolId: null },
      ],
    ],
  ]);
  expect(await session.save()).toBe(true);
  expect(commits).toEqual([4, 5]);
});

it.each([
  [500, 0],
  [399, 50],
])(
  'keeps %i tool moves and %i splits within the request limit without dropping off-page jobs',
  async (count, splitCount) => {
    const changes = Array.from({ length: count }, () => ({
      ...row,
      jobOrderId: crypto.randomUUID(),
      equipmentId: crypto.randomUUID(),
      toolId: crypto.randomUUID(),
    }));
    const splits = Array.from({ length: splitCount }, () => ({
      ...row,
      __typename: 'DraftSplit' as const,
      jobOrderId: crypto.randomUUID(),
      newJobOrderId: crypto.randomUUID(),
      quantity: '123456789012.123456',
    }));
    const saved = { ...restored, changes, splits };
    let moves = '';
    let encodedSplits = '';
    const session = createServerDraft({
      read: async () => saved,
      replace: async (input) => {
        moves = input.moves;
        encodedSplits = input.splits ?? '';
        return saved;
      },
      commit: async () => saved,
    });
    await session.load();
    await session.set(session.get().draft, plan);
    // Leave 2 kB for the mutation document and the rest of the envelope.
    expect(JSON.stringify({ moves, splits: encodedSplits }).length).toBeLessThan(98000);
    expect(JSON.parse(encodedSplits)).toHaveLength(splitCount);
    expect(JSON.parse(moves)).toEqual(
      changes.map((job) => [
        job.jobOrderId,
        job.equipmentId,
        12,
        '2026-11-04T08:00:00.000Z',
        job.toolId,
      ]),
    );
  },
);

it('E07-S03 restores a split outside the loaded page, renews it and saves without a move', async () => {
  const input = {
    jobOrderId: row.jobOrderId,
    baseVersion: 12,
    newJobOrderId: crypto.randomUUID(),
    quantity: '1.25',
  };
  const split = { ...row, ...input, __typename: 'DraftSplit' as const };
  const saved = { ...restored, changes: [], splits: [split] };
  const writes: unknown[] = [];
  const session = createServerDraft({
    read: async () => saved,
    replace: async (request) => {
      writes.push(request);
      return { ...saved, version: 4 };
    },
    commit: async (request) => {
      writes.push(request);
      return {
        version: 5,
        revision: '82',
        placements: [{ ...row, __typename: 'SavedPlacement' as const }],
      };
    },
  });
  await session.load();
  expect(session.view({ ...plan, productionOrders: [] }).splits).toMatchObject([
    { ...input, displayNumber: '1003.10', orderId: 'po-1003' },
  ]);
  await session.retry();
  expect(await session.save()).toBe(true);
  expect(writes).toEqual([
    { version: 3, moves: '[]', splits: JSON.stringify([input]) },
    { version: 4, expectedSplitCount: 1 },
  ]);
  expect(session.get().draft.splits ?? []).toEqual([]);
  expect(session.get().confirmation?.placements[0]?.displayNumber).toBe('1003.10');
});

it('E07-S03 keeps a queued split when autosave refuses a changed past move', async () => {
  const pending = Promise.withResolvers<typeof restored>();
  const input = {
    jobOrderId: 'jo-1001-10',
    baseVersion: 17,
    newJobOrderId: crypto.randomUUID(),
    quantity: '1.25',
  };
  const split = { ...input, orderId: 'po-1001', displayNumber: '1001.10' };
  const writes: unknown[] = [];
  const session = createServerDraft({
    read: async () => restored,
    replace: async (request) => {
      writes.push(request);
      if (writes.length === 1) return pending.promise;
      return {
        ...restored,
        version: 4,
        changes: [],
        splits: [{ ...row, ...split, __typename: 'DraftSplit', productionOrderId: split.orderId }],
      };
    },
    commit: async () => restored,
  });
  await session.load();
  const next = moveInDraft(
    plan,
    session.view(plan),
    { jobOrderId: row.jobOrderId, setupStartMs: Date.UTC(2026, 10, 4, 9) },
    { cascade: false },
  ).draft;
  const writing = session.set(next, plan);
  await session.set({ ...next, splits: [split] }, plan);
  pending.reject(past);
  await writing;
  await session.load();
  expect(session.get()).toMatchObject({ phase: 'refused', draft: { splits: [split] } });
  expect(await session.save()).toBe(false);
  expect(writes).toHaveLength(1);
  await session.set({ ...session.view(plan), changes: [] }, plan);
  expect(writes[1]).toEqual({ version: 3, moves: '[]', splits: JSON.stringify([input]) });
  expect(session.get()).toMatchObject({ phase: 'ready', draft: { splits: [split] } });
});

it('E07-S04 announces a reservation transfer for a draft containing only a split', async () => {
  const split = {
    ...row,
    __typename: 'DraftSplit' as const,
    newJobOrderId: crypto.randomUUID(),
    quantity: '1.25',
    holderIsMe: true,
  };
  let latest = split;
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [], splits: [latest] }),
    replace: async () => restored,
    commit: async () => {
      throw new Error('Review changes');
    },
  });
  await session.load();
  expect(session.takeTransfers()).toEqual([]);
  expect(await session.save()).toBe(false);
  latest = { ...split, status: 'LOCK_LOST', holderIsMe: false, heldByOther: true };
  await session.load();
  expect(session.get().draft.splits).toMatchObject([{ heldByOther: true, quantity: '1.25' }]);
  expect(session.takeTransfers()).toEqual(['1003.10']);
  expect(session.takeTransfers()).toEqual([]);
});

const mine = { ...row, holderIsMe: true, holderId: 'self' };
const taken = { ...row, heldByOther: true, holderId: 'other', status: 'LOCK_LOST' };

const namedConflicts = {
  ...restored,
  changes: [{ ...taken, holderName: 'Planner B' }],
  splits: [
    {
      ...row,
      __typename: 'DraftSplit' as const,
      jobOrderId: 'jo-1001-10',
      productionOrderId: 'po-1001',
      newJobOrderId: 'new',
      quantity: '1.25',
      status: 'STALE',
      changedByName: 'Planner C',
    },
  ],
};

it.each(['ready', 'failed', 'refused'] as const)(
  '#1200 removes names when a refresh loses permission on a %s draft',
  async (phase) => {
    const denied = new CombinedGraphQLErrors({
      errors: [
        { message: 'Denied', extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } },
      ],
    });
    const failure = new Error('Pending work');
    const session = createServerDraft({
      read: vi.fn().mockResolvedValueOnce(namedConflicts).mockRejectedValueOnce(denied),
      replace: async () => {
        throw failure;
      },
      commit: async () => {
        throw failure;
      },
    });
    await session.load();
    if (phase === 'failed') await session.set(session.view(plan), plan);
    if (phase === 'refused') await session.save();
    expect(session.get().phase).toBe(phase);
    await session.load();
    expect(session.get()).toMatchObject({
      phase: phase === 'ready' ? 'failed' : phase,
      error: phase === 'ready' ? denied : failure,
      retryWrite: phase === 'failed',
      draft: {
        changes: [{ jobOrderId: row.jobOrderId, holderName: null }],
        splits: [{ quantity: '1.25', changedByName: null }],
      },
    });
  },
);

it.each(['failed', 'refused'] as const)(
  '#1200 restores only names confirmed by a fresh read after a forbidden write: %s',
  async (phase) => {
    const denied = new CombinedGraphQLErrors({
      errors: [
        { message: 'Denied', extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } },
      ],
    });
    const refuse = async () => {
      throw denied;
    };
    const session = createServerDraft({
      read: vi
        .fn()
        .mockResolvedValueOnce(namedConflicts)
        .mockResolvedValue({
          ...namedConflicts,
          changes: [{ ...taken, holderName: 'Planner D' }],
          splits: namedConflicts.splits.map((split) => ({ ...split, changedByName: null })),
        }),
      replace: refuse,
      commit: refuse,
    });
    await session.load();
    if (phase === 'failed') await session.set(session.view(plan), plan);
    else await session.save();
    expect(session.get().draft.changes[0]?.holderName).toBeNull();
    await session.load();
    expect(session.get()).toMatchObject({
      phase,
      error: denied,
      retryWrite: phase === 'failed',
      draft: {
        changes: [{ holderName: 'Planner D' }],
        splits: [{ quantity: '1.25', changedByName: null }],
      },
    });
  },
);

it.each(['undo', 'redo'] as const)(
  '#1200 keeps revoked names hidden through %s and a failed autosave',
  async (direction) => {
    let revoked = false;
    const session = createServerDraft({
      read: async () =>
        revoked
          ? {
              ...namedConflicts,
              changes: namedConflicts.changes.map((change) => ({ ...change, holderName: null })),
              splits: namedConflicts.splits.map((split) => ({ ...split, changedByName: null })),
            }
          : namedConflicts,
      replace: async () => {
        if (revoked) throw new Error('Offline');
        return namedConflicts;
      },
      commit: async () => restored,
    });
    await session.load();
    await session.set(session.view(plan), plan);
    if (direction === 'redo') {
      expect(session.step('undo')).toBe(true);
      await vi.waitFor(() => expect(session.get().phase).toBe('ready'));
    }
    const names = (holderName: string | null, changedByName: string | null) => {
      expect(session.view(plan)).toMatchObject({
        changes: [{ holderName }],
        splits: [{ changedByName }],
      });
    };
    names('Planner B', 'Planner C');
    revoked = true;
    await session.load();
    names(null, null);
    expect(session.step(direction)).toBe(true);
    names(null, null);
    await vi.waitFor(() => expect(session.get().phase).toBe('failed'));
    names(null, null);
    revoked = false;
    await session.retry();
    names('Planner B', 'Planner C');
  },
);

it('#1200 clears names on missing server rows while keeping failed local moves and splits', async () => {
  let missing = false;
  const session = createServerDraft({
    read: async () => (missing ? { ...restored, changes: [], splits: [] } : namedConflicts),
    replace: async () => {
      throw new Error('Offline');
    },
    commit: async () => restored,
  });
  await session.load();
  await session.set(session.view(plan), plan);
  expect(session.get().phase).toBe('failed');
  missing = true;
  await session.load();
  expect(session.get().draft).toMatchObject({
    changes: [{ jobOrderId: row.jobOrderId, holderName: null }],
    splits: [{ quantity: '1.25', changedByName: null }],
  });
});

it('observes the first autosave reservation even when the next edit fails before the alert is read', async () => {
  const saved = { ...restored, version: 4, changes: [{ ...mine, baseVersion: 17 }] };
  const first = Promise.withResolvers<typeof saved>();
  const replace = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockRejectedValueOnce(new Error('Transferred'));
  const read = vi
    .fn()
    .mockResolvedValueOnce({ ...restored, changes: [] })
    .mockResolvedValue({ ...restored, version: 4, changes: [{ ...taken, baseVersion: 17 }] });
  const session = createServerDraft({ read, replace, commit: async () => restored });
  await session.load();
  const move = (hour: number) =>
    moveInDraft(
      plan,
      session.view(plan),
      {
        jobOrderId: row.jobOrderId,
        setupStartMs: Date.UTC(2026, 10, 4, hour),
      },
      { cascade: false },
    ).draft;
  const pending = session.set(move(8), plan);
  await session.set(move(9), plan);
  await session.load();
  first.resolve(saved);
  await pending;
  expect(session.get()).toMatchObject({
    phase: 'failed',
    retryWrite: true,
    canUndo: true,
    draft: { changes: [{ heldByOther: true, to: { setupStartMs: Date.UTC(2026, 10, 4, 9) } }] },
  });
  expect(session.takeTransfers()).toEqual(['1003.10']);
  expect(session.takeTransfers()).toEqual([]);
});

it('keeps the acknowledged holder and the queued start when the next write fails', async () => {
  const saved = { ...restored, version: 4, changes: [taken] };
  const first = Promise.withResolvers<typeof saved>();
  const replace = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockRejectedValueOnce(new Error('Offline'));
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [mine] }),
    replace,
    commit: async () => restored,
  });
  await session.load();
  const move = (hour: number) =>
    moveInDraft(
      plan,
      session.view(plan),
      { jobOrderId: row.jobOrderId, setupStartMs: Date.UTC(2026, 10, 4, hour) },
      { cascade: false },
    ).draft;
  const pending = session.set(move(9), plan);
  await session.set(move(11), plan);
  first.resolve(saved);
  await pending;
  expect(session.get()).toMatchObject({
    phase: 'failed',
    retryWrite: true,
    canUndo: true,
    draft: {
      changes: [
        {
          holderId: 'other',
          heldByOther: true,
          holderIsMe: false,
          to: { setupStartMs: Date.UTC(2026, 10, 4, 11) },
        },
      ],
    },
  });
  expect(session.takeTransfers()).toEqual(['1003.10']);
});

it('DR2 Back to draft keeps both moves and history but drops the review on the next Save', async () => {
  const second = {
    ...row,
    jobOrderId: 'jo-1001-10',
    displayNumber: '1001.10',
    productionOrderId: 'po-1001',
  };
  const replace = vi.fn(async () => ({ ...restored, version: 4, changes: [row, second] }));
  const commit = vi.fn().mockRejectedValue(
    new CombinedGraphQLErrors({
      errors: [
        {
          message: 'Conflict',
          extensions: { errorCode: 'planning.confirm_conflicts', details: { review: 'old' } },
        },
      ],
    }),
  );
  const session = createServerDraft({ read: async () => restored, replace, commit });
  await session.load();
  await session.set(
    moveInDraft(
      plan,
      session.view(plan),
      {
        jobOrderId: second.jobOrderId,
        setupStartMs: Date.UTC(2026, 10, 4, 8),
      },
      { cascade: false },
    ).draft,
    plan,
  );
  expect(await session.save()).toBe(false);
  expect(session.get().phase).toBe('refused');
  session.backToDraft();
  expect(session.get()).toMatchObject({
    phase: 'ready',
    error: undefined,
    canUndo: true,
    draft: { changes: [{ jobOrderId: 'jo-1003-10' }, { jobOrderId: 'jo-1001-10' }] },
  });
  expect(replace).toHaveBeenCalledTimes(1);
  expect(commit).toHaveBeenCalledTimes(1);
  await session.save();
  expect(commit).toHaveBeenNthCalledWith(2, { version: 4 });
});

it('explicitly renews a released reservation during review and drops the old review token', async () => {
  let latest = mine;
  const replace = vi.fn(async () => ({ ...restored, version: 4, changes: [mine] }));
  const commit = vi
    .fn()
    .mockRejectedValueOnce(
      new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Conflict',
            extensions: { errorCode: 'planning.confirm_conflicts', details: { review: 'old' } },
          },
        ],
      }),
    )
    .mockResolvedValue({ version: 5 });
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [latest] }),
    replace,
    commit,
  });
  await session.load();
  await session.save();
  latest = taken;
  await session.load();
  await session.retry();
  expect(replace).not.toHaveBeenCalled();
  latest = { ...taken, heldByOther: false };
  await session.load();
  expect(session.get().phase).toBe('refused');
  expect(replace).not.toHaveBeenCalled();
  await session.retry();
  expect(replace).toHaveBeenCalledWith({
    version: 3,
    splits: '[]',
    moves: JSON.stringify([
      {
        jobOrderId: row.jobOrderId,
        equipmentId: row.equipmentId,
        toolId: 'tool-8',
        baseVersion: 12,
        setupStartAt: row.setupStartAt,
      },
    ]),
  });
  expect(session.get()).toMatchObject({ phase: 'ready', error: undefined });
  await session.save();
  expect(commit).toHaveBeenLastCalledWith({ version: 4 });
});

it.each(['refused', 'failed'])(
  'retries failed ownership reads while %s without another event',
  async (phase) => {
    vi.useFakeTimers();
    const error = new Error('Pending work');
    const read = vi
      .fn()
      .mockResolvedValueOnce({ ...restored, changes: [mine] })
      .mockRejectedValueOnce(new Error('Offline'))
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValue({ ...restored, changes: [taken] });
    const replace = vi.fn(async () => {
      throw error;
    });
    const session = createServerDraft({
      read,
      replace,
      commit: async () => {
        throw error;
      },
    });
    const detach = session.subscribe(() => {});
    try {
      await session.load();
      session.takeTransfers();
      if (phase === 'refused') await session.save();
      else await session.set(session.view(plan), plan);
      await session.load();
      await vi.advanceTimersByTimeAsync(2999);
      expect(read).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(session.takeTransfers()).toEqual(['1003.10']);
      expect(session.get()).toMatchObject({ phase, error, retryWrite: phase === 'failed' });
      expect(replace).toHaveBeenCalledTimes(phase === 'failed' ? 1 : 0);
      read.mockRejectedValue(new Error('Offline'));
      await session.load();
      await vi.advanceTimersByTimeAsync(61000);
      expect(read).toHaveBeenCalledTimes(11);
      detach();
      await vi.advanceTimersByTimeAsync(60000);
      expect(read).toHaveBeenCalledTimes(11);
    } finally {
      detach();
      vi.useRealTimers();
    }
  },
);

it.each(['LOCK_LOST', 'STALE'])(
  'refreshes an off-page %s transfer at expiry without extending it',
  async (status) => {
    vi.useFakeTimers();
    const expiresAt = new Date(Date.now() + 10000).toISOString();
    let heldByOther = true;
    const read = vi.fn(async () => ({
      ...restored,
      changes: [{ ...taken, status, expiresAt, heldByOther }],
    }));
    const replace = vi.fn(async () => restored);
    const session = createServerDraft({ read, replace, commit: async () => restored });
    const detach = session.subscribe(() => {});
    try {
      await session.load();
      const emptyPage = { ...plan, productionOrders: [] };
      await vi.advanceTimersByTimeAsync(9999);
      expect(session.view(emptyPage).changes[0]?.heldByOther).toBe(true);
      heldByOther = false;
      await vi.advanceTimersByTimeAsync(1);
      expect(session.view(emptyPage).changes[0]).toMatchObject({ status, heldByOther: false });
      await vi.advanceTimersByTimeAsync(60000);
      expect(read).toHaveBeenCalledTimes(2);
      expect(replace).not.toHaveBeenCalled();
    } finally {
      detach();
      vi.useRealTimers();
    }
  },
);

it.each(['saving', 'refused'])(
  'reports a transfer while %s without dismissing review',
  async (phase) => {
    const refusal = new Error('Review conflicts');
    let latest = { ...restored, changes: [mine] };
    const session = createServerDraft({
      read: async () => latest,
      replace: async () => latest,
      commit: async () => {
        throw refusal;
      },
    });
    await session.load();
    session.takeTransfers();
    const pending = session.save();
    if (phase === 'refused') await pending;
    latest = { ...restored, changes: [taken] };
    await session.load();
    await pending;
    expect(session.get()).toMatchObject({
      phase: 'refused',
      error: refusal,
      draft: { changes: [{ status: 'LOCK_LOST', heldByOther: true }] },
    });
    expect(session.takeTransfers()).toEqual(['1003.10']);
    expect(session.takeTransfers()).toEqual([]);
  },
);

it.each([true, false])(
  'reconciles an event during autosave (success: %s) and keeps local work',
  async (success) => {
    let reads = 0;
    const session = createServerDraft({
      read: async () =>
        ++reads === 1
          ? { ...restored, changes: [mine] }
          : {
              ...restored,
              version: 4,
              changes: [taken],
            },
      replace: async () => {
        if (!success) throw new Error('Offline');
        return { ...restored, version: 4, changes: [mine] };
      },
      commit: async () => restored,
    });
    await session.load();
    session.takeTransfers();
    const alerts: string[] = [];
    const detach = session.subscribe(() => alerts.push(...session.takeTransfers()));
    const setupStartMs = Date.UTC(2026, 10, 4, 9);
    const next = moveInDraft(
      plan,
      session.view(plan),
      { jobOrderId: row.jobOrderId, setupStartMs },
      { cascade: false },
    );
    const pending = session.set(next.draft, plan);
    void session.load();
    void session.load();
    await pending;
    expect(session.get()).toMatchObject({
      phase: success ? 'ready' : 'failed',
      retryWrite: !success,
      canUndo: true,
      draft: { changes: [{ heldByOther: true, ...(!success && { to: { setupStartMs } }) }] },
    });
    detach();
    expect(alerts).toEqual(['1003.10']);
    expect(reads).toBe(2);
  },
);

it('announces a retained stale reservation only when the holder changes', async () => {
  const stale = { ...row, status: 'STALE', holderIsMe: true, holderId: 'self' };
  let latest = stale;
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [latest] }),
    replace: async () => restored,
    commit: async () => restored,
  });
  await session.load();
  expect(session.takeTransfers()).toEqual([]);
  latest = { ...stale, heldByOther: true, holderIsMe: false, holderId: 'other' };
  await session.load();
  // The board detached before the response arrived. Gantt attaches to the same session.
  expect(session.takeTransfers()).toEqual(['1003.10']);
  await session.load();
  expect(session.takeTransfers()).toEqual([]);
});

it('keeps the committed revision and server times when a refresh arrives during Save', async () => {
  const placement = {
    ...row,
    __typename: 'SavedPlacement' as const,
    endAt: '2026-11-04T11:00:00.000Z',
  };
  const session = createServerDraft({
    read: async () => restored,
    replace: async () => restored,
    commit: async () => ({ version: 4, revision: '81', placements: [placement] }),
  });
  await session.load();
  const pending = session.save();
  await session.load();
  await pending;
  expect(session.get().draft.changes).toEqual([]);
  expect(session.get().confirmation).toMatchObject({
    revision: '81',
    placements: [{ displayNumber: '1003.10', endAt: placement.endAt }],
  });
});

it('rereads ownership when Save interrupts a refresh and then fails', async () => {
  const slow = Promise.withResolvers<typeof restored>();
  let reads = 0;
  const session = createServerDraft({
    read: async () => {
      reads++;
      if (reads === 2) return slow.promise;
      return { ...restored, changes: [reads === 1 ? mine : taken] };
    },
    replace: async () => restored,
    commit: async () => {
      throw new Error('Review conflicts');
    },
  });
  await session.load();
  session.takeTransfers();
  const refresh = session.load();
  await session.save();
  slow.resolve(restored);
  await refresh;
  expect(session.takeTransfers()).toEqual(['1003.10']);
});

it('#1401 a number learned during autosave reaches subscribers without a second write and expires with the job', async () => {
  const saved = { ...restored, changes: [{ ...row, displayNumber: null }] };
  const pending = Promise.withResolvers<typeof saved>();
  const replace = vi.fn(() => pending.promise);
  let active = true;
  const api = {
    read: async () => (active ? saved : { ...saved, changes: [] }),
    replace,
    commit: vi.fn(),
  };
  const session = createServerDraft(api, 'pyr');
  await session.load();
  const writing = session.set(session.get().draft, plan);
  const source = session.get().draft;
  const seen: string[] = [];
  const unsubscribe = session.subscribe(() => {
    for (const change of session.get().draft.changes) seen.push(change.displayNumber);
  });
  const view = session.view(plan);
  expect(session.get().draft.changes[0]?.displayNumber).toBe('unavailable job 1');
  session.rememberJobNumbers(source, view);
  expect(seen).toEqual(['1003.10']);
  unsubscribe();
  pending.resolve({ ...saved, version: 4 });
  await writing;
  expect(replace).toHaveBeenCalledTimes(1);
  expect(session.get().draft.changes[0]?.displayNumber).toBe('1003.10');

  const other = createServerDraft(api, 'pyr');
  await other.load();
  expect(other.get().draft.changes[0]?.displayNumber).toBe('unavailable job 1');
  active = false;
  await session.load(true);
  expect(session.get().draft.changes).toHaveLength(0);
  active = true;
  await session.load(true);
  session.rememberJobNumbers(source, view);
  expect(session.get().draft.changes[0]?.displayNumber).toBe('unavailable job 1');
});

it.each(['undo', 'redo'] as const)(
  '#1401 keeps learned numbers through %s of an unrelated edit and a discarded and restored split',
  async (direction) => {
    const saved = {
      ...restored,
      changes: [{ ...row, displayNumber: null }],
      splits: [
        {
          ...row,
          __typename: 'DraftSplit' as const,
          jobOrderId: 'jo-1001-10',
          productionOrderId: 'po-1001',
          newJobOrderId: 'new',
          quantity: '4',
          displayNumber: null,
        },
      ],
    };
    const session = createServerDraft({
      read: async () => saved,
      replace: async ({ splits }) => (splits === '[]' ? { ...saved, splits: [] } : saved),
      commit: vi.fn(),
    });
    const empty = { ...plan, productionOrders: [] };
    const step = async (action: 'undo' | 'redo') => {
      expect(session.step(action)).toBe(true);
      await vi.waitFor(() => expect(session.get().phase).toBe('ready'));
    };
    await session.load();
    const original = session.get().draft;
    await session.set({ ...original, splits: [] }, empty);
    await session.set(original, empty);
    if (direction === 'redo') {
      await step('undo');
      await step('undo');
    }
    session.rememberJobNumbers(session.get().draft, session.view(plan));
    await step(direction);
    expect(session.view(empty).splits).toHaveLength(0);
    expect(session.view(empty).changes[0]?.displayNumber).toBe('1003.10');
    await step(direction);
    expect(session.view(empty).splits[0]?.displayNumber).toBe('1001.10');
    expect(session.view(empty).changes[0]?.from).toBeUndefined();
    await session.load(true);
    expect(session.get()).toMatchObject({ canUndo: false, canRedo: false });
    expect(session.view(empty).splits[0]?.displayNumber).toBe('1001.10');
  },
);

it('names a restored move before its order page loads', async () => {
  const session = createServerDraft({
    read: async () => restored,
    replace: async () => restored,
    commit: async () => restored,
  });
  await session.load();
  expect(session.view({ ...plan, productionOrders: [] }).changes[0]?.displayNumber).toBe('1003.10');
});

it('DR4 transfers only the reviewed reservation and uses the returned draft version on the next save', async () => {
  const sent: unknown[] = [];
  const session = createServerDraft({
    read: async () => restored,
    replace: async () => restored,
    transfer: async (input) => {
      sent.push(input);
      return { ...restored, version: 4 };
    },
    commit: async (input) => {
      sent.push(input);
      return { ...restored, version: 5, changes: [] };
    },
  });
  const target = {
    productionOrderId: crypto.randomUUID(),
    expectedHolderId: crypto.randomUUID(),
    expectedReservationId: crypto.randomUUID(),
  };
  await session.load();
  expect(await session.transfer({ ...target, reason: '  ' })).toBe(false);
  const first = session.transfer({ ...target, reason: '  Shift handover  ' });
  expect(await session.transfer({ ...target, reason: 'Duplicate' })).toBe(false);
  expect(await first).toBe(true);
  expect(session.get().draft.changes[0]?.jobOrderId).toBe(row.jobOrderId);
  expect(await session.save()).toBe(true);
  expect(sent).toEqual([{ ...target, version: 3, reason: 'Shift handover' }, { version: 4 }]);
});

it('DR4 keeps private changes and requires a reload if the reservation changed', async () => {
  let writes = 0;
  const session = createServerDraft({
    read: async () => restored,
    replace: async () => {
      writes++;
      return restored;
    },
    commit: async () => restored,
    transfer: async () => {
      throw new Error('Changed holder');
    },
  });
  await session.load();
  expect(
    await session.transfer({
      productionOrderId: crypto.randomUUID(),
      expectedHolderId: crypto.randomUUID(),
      expectedReservationId: crypto.randomUUID(),
      reason: 'Shift handover',
    }),
  ).toBe(false);
  expect(session.get().phase).toBe('failed');
  await session.retry();
  expect(writes).toBe(0);
  expect(session.get().draft.changes[0]?.jobOrderId).toBe(row.jobOrderId);
  expect(await session.save()).toBe(false);
  await session.load(true);
  expect(session.get().phase).toBe('ready');
});

it('uses the server machine durations for restored draft work', async () => {
  const session = createServerDraft({
    read: async () => restored,
    replace: async () => restored,
    commit: async () => restored,
  });
  await session.load();
  const preview = applyDraft(plan, session.view(plan));
  expect(
    preview.productionOrders
      .flatMap((order) => order.jobOrders)
      .find((job) => job.id === row.jobOrderId),
  ).toMatchObject({ plannedRunS: 6600, plannedSetupS: 600 });
});

it('DR1 an undo during autosave sends the restored draft with the acknowledged version, then Save clears history', async () => {
  const first = Promise.withResolvers<typeof restored>();
  const versions: number[] = [];
  const commits: number[] = [];
  const session = createServerDraft({
    read: async () => restored,
    replace: async (input) => {
      versions.push(input.version);
      return versions.length === 1 ? first.promise : { ...restored, version: 5 };
    },
    commit: async (input) => {
      commits.push(input.version);
      return { ...restored, version: 6, changes: [] };
    },
  });
  await session.load();
  const pending = session.set({ runs: [], changes: [] }, plan);
  expect(session.step('undo')).toBe(true);
  expect(session.get().draft.changes).toHaveLength(1);
  await session.save();
  expect(commits).toEqual([]);
  expect(versions).toEqual([3]);
  first.resolve({ ...restored, version: 4, changes: [] });
  await pending;
  expect(versions).toEqual([3, 4]);
  expect(session.view(plan).changes).toHaveLength(1);
  expect(session.get().canRedo).toBe(true);
  await session.save();
  expect(commits).toEqual([5]);
  expect(session.get()).toMatchObject({ canUndo: false, canRedo: false, draft: { changes: [] } });
});

const splitPlan = {
  ...plan,
  productionOrders: plan.productionOrders.map((order) => ({
    ...order,
    jobOrders: order.jobOrders.map((job) => ({
      ...job,
      quantityText: '99999999999.250001',
      quantity: 99999999999.25,
    })),
  })),
};

it('#95 reviews a stale split at full precision and rebases only that split on request', async () => {
  const split = {
    ...row,
    __typename: 'DraftSplit' as const,
    newJobOrderId: 'second',
    quantity: '2',
  };
  const saved = {
    ...restored,
    splits: [...namedConflicts.splits, { ...split, jobOrderId: 'other' }],
  };
  const replace = vi.fn(async (_input: { moves: string; splits?: string | null }) => saved);
  const session = createServerDraft({
    read: async () => saved,
    currentJob: async () => ({ version: 17, status: 'planned' }),
    replace,
    commit: async () => restored,
  });
  await session.load();
  const reviewed = session.view(splitPlan).splits[0];
  expect(reviewed?.review).toEqual({
    version: 17,
    quantity: '99999999999.250001',
    remaining: '99999999998.000001',
  });
  await session.rebase('jo-1001-10', splitPlan);
  if (!reviewed?.review) throw new Error('Missing split review');
  await session.rebase('jo-1001-10', splitPlan, {
    ...reviewed,
    review: { ...reviewed.review, quantity: '3', remaining: '1.75' },
  });
  expect(replace).not.toHaveBeenCalled();
  await session.rebase('jo-1001-10', splitPlan, reviewed);
  const request = replace.mock.calls[0]?.[0];
  expect(JSON.parse(request?.splits ?? '[]')).toEqual([
    { jobOrderId: 'jo-1001-10', newJobOrderId: 'new', quantity: '1.25', baseVersion: 17 },
    { jobOrderId: 'other', newJobOrderId: 'second', quantity: '2', baseVersion: 12 },
  ]);
  expect(JSON.parse(request?.moves ?? '[]')).toEqual([
    {
      jobOrderId: row.jobOrderId,
      baseVersion: 12,
      toolId: 'tool-8',
      equipmentId: row.equipmentId,
      setupStartAt: row.setupStartAt,
    },
  ]);
});

it.each([
  ['changed again', { version: 18, status: 'planned' }],
  ['started', { version: 17, status: 'started' }],
  ['inaccessible', undefined],
] as const)('#95 keeps the original split when the job is %s at reapply', async (_, job) => {
  const replace = vi.fn(async () => restored);
  const session = createServerDraft({
    read: async () => namedConflicts,
    currentJob: async () => job,
    replace,
    commit: async () => restored,
  });
  await session.load();
  await session.rebase('jo-1001-10', splitPlan, session.view(splitPlan).splits[0]);
  expect(session.get()).toMatchObject({
    phase: 'failed',
    error: 'split-review-changed',
    retryWrite: false,
    draft: { splits: [{ baseVersion: 12, newJobOrderId: 'new', quantity: '1.25' }] },
  });
  expect(replace).not.toHaveBeenCalled();
});

it.each([
  ['locked operation', true, '3'],
  ['zero remainder', false, '1.25'],
  ['negative remainder', false, '1.249999'],
] as const)('#95 refuses to reapply a split with a %s', async (_, isLocked, quantityText) => {
  const currentJob = vi.fn(async () => ({ version: 17, status: 'planned' }));
  const session = createServerDraft({
    read: async () => namedConflicts,
    currentJob,
    replace: async () => restored,
    commit: async () => restored,
  });
  await session.load();
  const latest = {
    ...plan,
    productionOrders: plan.productionOrders.map((order) => ({
      ...order,
      operations: order.operations.map((operation) => ({ ...operation, isLocked })),
      jobOrders: order.jobOrders.map((job) => ({ ...job, quantityText })),
    })),
  };
  const split = session.view(latest).splits[0];
  expect(split?.review?.remaining).toBeUndefined();
  await session.rebase('jo-1001-10', latest, split);
  expect(currentJob).not.toHaveBeenCalled();
});

it('finishes Reapply when polling refreshes the draft during the job lookup', async () => {
  const lookup = Promise.withResolvers<{ version: number; status: string }>();
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [{ ...row, status: 'STALE' }] }),
    currentJob: () => lookup.promise,
    replace: async () => ({ ...restored, version: 4, changes: [{ ...row, baseVersion: 23 }] }),
    commit: async () => restored,
  });
  await session.load();
  const pending = session.rebase(row.jobOrderId, plan);
  await session.load();
  lookup.resolve({ version: 23, status: 'planned' });
  await pending;
  expect(session.get().draft.changes[0]?.baseVersion).toBe(23);
});

it('#95 reapplies a stale off-page move only after the other planner releases it', async () => {
  const writes: string[] = [];
  let heldByOther = true;
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [{ ...row, status: 'STALE', heldByOther }] }),
    currentJob: async (orderId: string, jobOrderId: string) => {
      expect([orderId, jobOrderId]).toEqual([row.productionOrderId, row.jobOrderId]);
      return { version: 23, status: 'planned' };
    },
    replace: async (input) => {
      writes.push(input.moves);
      return { ...restored, version: 4 };
    },
    commit: async () => restored,
  });
  const emptyPage = { ...plan, productionOrders: [] };
  await session.load();
  await session.rebase(row.jobOrderId, emptyPage);
  expect(writes).toEqual([]);
  expect(session.view(emptyPage).changes[0]?.baseVersion).toBe(12);
  heldByOther = false;
  await session.load();
  await session.rebase(row.jobOrderId, emptyPage);
  expect(JSON.parse(writes[0] ?? '[]')).toMatchObject([
    { jobOrderId: row.jobOrderId, baseVersion: 23 },
  ]);
});

it('keeps the move and reports a failed reapply when the job has started', async () => {
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [{ ...row, status: 'STALE' }] }),
    currentJob: async () => ({ version: 23, status: 'started' }),
    replace: async () => {
      throw new Error('Unexpected replacement');
    },
    commit: async () => restored,
  });
  await session.load();
  await session.rebase(row.jobOrderId, { ...plan, productionOrders: [] });
  expect(session.get()).toMatchObject({
    phase: 'failed',
    retryWrite: false,
    draft: { changes: [{ baseVersion: 12 }] },
  });
});

it('rebases a stale move only on explicit request, keeping the proposed machine and time', async () => {
  const writes: string[] = [];
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [{ ...row, status: 'STALE' }] }),
    replace: async (input) => {
      writes.push(input.moves);
      return { ...restored, version: 4, changes: [{ ...row, baseVersion: 17 }] };
    },
    commit: async () => restored,
  });
  await session.load();
  expect(writes).toEqual([]);
  await session.rebase(row.jobOrderId, plan);
  expect(JSON.parse(writes[0] ?? '[]')).toEqual([
    {
      jobOrderId: row.jobOrderId,
      baseVersion: 17,
      toolId: 'tool-8',
      equipmentId: row.equipmentId,
      setupStartAt: row.setupStartAt,
    },
  ]);
  expect(session.get().canUndo).toBe(false);
});

const past = new CombinedGraphQLErrors({
  errors: [
    {
      message: 'Choose a setup start at or after now.',
      extensions: { errorCode: 'planning.job_order.past', details: { jobOrderId: row.jobOrderId } },
    },
  ],
});

it('ADR0089 keeps an expired autosave editable and blocks Save until undo syncs', async () => {
  const writes: string[] = [];
  const stale = {
    ...row,
    jobOrderId: 'jo-1001-10',
    productionOrderId: 'po-1001',
    displayNumber: '1001.10',
    status: 'STALE',
  };
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [row, stale] }),
    replace: async ({ moves }) => {
      writes.push(moves);
      if (writes.length === 1) throw past;
      return { ...restored, version: 4 };
    },
    commit: async () => ({ version: 5 }),
  });
  await session.load();
  const next = moveInDraft(
    plan,
    session.view(plan),
    {
      jobOrderId: row.jobOrderId,
      setupStartMs: Date.UTC(2026, 10, 4, 9),
    },
    { cascade: false },
  ).draft;
  await session.set(next, plan);
  await session.load();
  expect(session.get().draft.changes[0]?.to.setupStartMs).toBe(Date.UTC(2026, 10, 4, 9));
  expect(await session.save()).toBe(false);
  await session.rebase(stale.jobOrderId, plan);
  expect(session.get().phase).toBe('refused');
  await session.retry();
  expect(writes).toHaveLength(1);
  expect(session.step('undo')).toBe(true);
  expect(JSON.parse(writes[1] ?? '[]')).toMatchObject([
    { setupStartAt: row.setupStartAt },
    { jobOrderId: stale.jobOrderId, baseVersion: stale.baseVersion },
  ]);
});

it('resends a queued tool undo when a tool-only edit is refused as past', async () => {
  const pending = Promise.withResolvers<typeof restored>();
  const writes: { version: number; moves: string }[] = [];
  const session = createServerDraft({
    read: async () => restored,
    replace: async (input) => {
      writes.push(input);
      return writes.length === 1 ? pending.promise : { ...restored, version: 4 };
    },
    commit: async () => restored,
  });
  await session.load();
  const draft = session.view(plan);
  const writing = session.set(
    { ...draft, changes: draft.changes.map((change) => ({ ...change, toolId: null })) },
    plan,
  );
  expect(session.step('undo')).toBe(true);
  pending.reject(past);
  await writing;
  expect(writes.map(({ version, moves }) => [version, JSON.parse(moves)[0].toolId])).toEqual([
    [3, null],
    [3, 'tool-8'],
  ]);
  expect(session.get().phase).toBe('ready');
});

it('ADR0089 sends a queued correction at the unchanged version after a past refusal', async () => {
  const pending = Promise.withResolvers<typeof restored>();
  const writes: { version: number; moves: string }[] = [];
  const session = createServerDraft({
    read: async () => restored,
    replace: async (input) => {
      writes.push(input);
      return writes.length === 1 ? pending.promise : { ...restored, version: 4, changes: [] };
    },
    commit: async () => restored,
  });
  await session.load();
  const next = moveInDraft(
    plan,
    session.view(plan),
    {
      jobOrderId: row.jobOrderId,
      setupStartMs: Date.UTC(2026, 10, 4, 9),
    },
    { cascade: false },
  ).draft;
  const writing = session.set(next, plan);
  await session.clear();
  pending.reject(past);
  await writing;
  expect(writes[1]).toEqual({ version: 3, moves: '[]', splits: '[]' });
  expect(session.get()).toMatchObject({ phase: 'ready', draft: { changes: [] } });
});

it('ADR0089 keeps a queued edit to another job until the elapsed change is discarded', async () => {
  const pending = Promise.withResolvers<typeof restored>();
  const writes: string[] = [];
  const other = {
    ...row,
    jobOrderId: 'jo-1001-10',
    displayNumber: '1001.10',
    productionOrderId: 'po-1001',
  };
  const session = createServerDraft({
    read: async () => ({ ...restored, changes: [] }),
    replace: async ({ moves }) => {
      writes.push(moves);
      return writes.length === 1 ? pending.promise : { ...restored, version: 4, changes: [other] };
    },
    commit: async () => restored,
  });
  await session.load();
  const move = (jobOrderId: string, hour: number) =>
    moveInDraft(
      plan,
      session.view(plan),
      { jobOrderId, setupStartMs: Date.UTC(2026, 10, 4, hour) },
      { cascade: false },
    ).draft;
  const writing = session.set(move(row.jobOrderId, 9), plan);
  await session.set(move(other.jobOrderId, 11), plan);
  pending.reject(past);
  await writing;
  await session.load();
  expect(writes).toHaveLength(1);
  const draft = session.view(plan);
  expect(draft.changes).toHaveLength(2);
  await session.set(
    { ...draft, changes: draft.changes.filter((change) => change.jobOrderId !== row.jobOrderId) },
    plan,
  );
  expect(JSON.parse(writes[1] ?? '[]')).toMatchObject([
    { jobOrderId: other.jobOrderId, setupStartAt: '2026-11-04T11:00:00.000Z' },
  ]);
});

it('DR2 a refused write preserves local work, blocks Save and reloads explicitly', async () => {
  const session = createServerDraft({
    read: async () => restored,
    replace: async () => {
      throw new Error('conflict');
    },
    commit: async () => {
      throw new Error('Unexpected save');
    },
  });
  await session.load();
  await session.set({ runs: [], changes: [] }, plan);
  expect(session.get().phase).toBe('failed');
  expect(await session.save()).toBe(false);
  expect(session.view(plan).changes).toHaveLength(0);
  await session.load(true);
  expect(session.view(plan).changes).toHaveLength(1);
  expect(session.get().canUndo).toBe(false);
});

it.each(['version change', 'forced reload'])(
  '#1385 keeps surviving job labels and distinguishes a new split after a %s while resetting local edits',
  async (mode) => {
    const gone = { ...row, status: 'ROW_GONE', displayNumber: null };
    const first = { ...gone, jobOrderId: 'first' };
    const second = { ...gone, jobOrderId: 'second' };
    const initial = { ...restored, changes: [first, second] };
    const replacement = {
      ...restored,
      version: mode === 'version change' ? 5 : 4,
      changes: [second],
      splits: [
        {
          ...gone,
          __typename: 'DraftSplit' as const,
          jobOrderId: 'third',
          newJobOrderId: 'new',
          quantity: '4',
        },
      ],
    };
    let refreshed = false;
    const session = createServerDraft(
      {
        read: async () => (refreshed ? replacement : initial),
        replace: async () => ({ ...initial, version: 4 }),
        commit: vi.fn(),
      },
      'plant-a',
    );
    await session.load();
    const { draft } = session.get();
    await session.set(
      {
        ...draft,
        changes: draft.changes.map((change) => ({ ...change, from: change.to })),
      },
      plan,
    );
    expect(session.get().canUndo).toBe(true);
    expect(session.get().draft.changes[1]).toMatchObject({
      displayNumber: 'unavailable job 2',
      from: { setupStartMs: Date.parse(row.setupStartAt) },
    });

    refreshed = true;
    await session.load(mode === 'forced reload');
    const current = session.get();
    expect(current.draft.changes).toMatchObject([
      { jobOrderId: 'second', displayNumber: 'unavailable job 2' },
    ]);
    expect(current.draft.splits).toMatchObject([
      { jobOrderId: 'third', displayNumber: 'unavailable job 3' },
    ]);
    expect(current.draft.changes[0]?.from).toBeUndefined();
    expect(current.canUndo).toBe(false);
  },
);

it('DR1 restores the draft without creating undo history and keeps its base across a plan refresh', async () => {
  const writes: string[] = [];
  const session = createServerDraft({
    read: async () => restored,
    replace: async (input) => {
      writes.push(input.moves);
      return { ...restored, version: 4 };
    },
    commit: async () => {
      throw new Error('Unexpected save');
    },
  });
  await session.load();
  const draft = session.view(plan);
  expect(draft.changes[0]).toMatchObject({
    displayNumber: '1003.10',
    equipment: plan.equipment[0]?.code,
    to: { endMs: Date.parse(row.endAt) },
  });
  expect(session.get().canUndo).toBe(false);
  const next = moveInDraft(
    plan,
    draft,
    { jobOrderId: row.jobOrderId, setupStartMs: Date.UTC(2026, 10, 4, 9) },
    { cascade: false },
  ).draft;
  await session.set(next, plan);
  expect(JSON.parse(writes[0] ?? '[]')).toEqual([
    {
      jobOrderId: row.jobOrderId,
      baseVersion: 12,
      toolId: 'tool-8',
      equipmentId: row.equipmentId,
      setupStartAt: '2026-11-04T09:00:00.000Z',
    },
  ]);
});
