// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { CombinedGraphQLErrors } from '@apollo/client';
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import { PresentationProvider } from '@northmes/ui';
import { ShellProvider } from '@northmes/web-sdk';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { DraftNotice } from '../../../src/modules/planning/draft-notice.tsx';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  type DraftConflict,
  discardChange,
  type GanttDraft,
} from '../../../src/modules/planning/gantt-draft.ts';
import {
  PlantDraftContext,
  saveAnnouncement,
  usePlanningDraft,
} from '../../../src/modules/planning/planning-draft.tsx';
import { GanttDraftDrawer } from '../../../src/modules/planning/screens/gantt/gantt-draft-drawer.tsx';
import { createServerDraft } from '../../../src/modules/planning/server-draft.ts';

afterEach(cleanup);

const placement = {
  __typename: 'SavedPlacement' as const,
  jobOrderId: 'j',
  equipmentId: 'press',
  toolId: null,
  displayNumber: '42.10',
  setupStartAt: '2030-01-07T22:45:00Z',
  runStartAt: '2030-01-07T23:05:00Z',
  endAt: '2030-01-08T01:15:00Z',
};

const formats = {
  timeZone: 'UTC',
  dateFormat: 'dmyDot',
  hourCycle: 'h12',
  numberFormat: 'commaPoint',
} as const;
const label = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Stockholm' ? '' : ' CET';

it('#1395 announces the local zone once for an ordinary shift', () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local = (hour: number) => new Date(2030, 0, 8, hour).toISOString();
  const shift = { ...placement, setupStartAt: local(10), runStartAt: local(11), endAt: local(14) };
  expect(saveAnnouncement(1, [shift], zone, DEFAULT_PRESENTATION)).toBe(
    `1 change saved. Setup 2030-01-08 10:00, run 2030-01-08 11:00, end 2030-01-08 14:00 (${zone}).`,
  );
});

it('#1395 announces confirmed times across midnight with resolved formats and the plan clock', () => {
  expect(saveAnnouncement(1, [placement], 'Europe/Stockholm', formats)).toBe(
    `1 change saved. Setup 07.01.2030 11:45 pm${label}, run 08.01.2030 12:05 am${label}, end 08.01.2030 2:15 am${label} (Europe/Stockholm).`,
  );
});

const repeatedHour = {
  ...placement,
  setupStartAt: '2026-10-25T00:30:00Z',
  runStartAt: '2026-10-25T01:30:00Z',
  endAt: '2026-10-25T02:00:00Z',
};

it('#95 distinguishes the two occurrences of 02:30 when the plant clock goes back', () => {
  expect(saveAnnouncement(1, [repeatedHour], 'Europe/Stockholm', formats)).toContain(
    'Setup 25.10.2026 2:30 am CEST, run 25.10.2026 2:30 am CET',
  );
});

it('#1395 shows confirmed times in the plan zone with resolved formats across the repeated hour', async () => {
  render(
    <PresentationProvider value={formats}>
      <DraftNotice
        draft={{ runs: [], changes: [] }}
        history={{
          undo: undefined,
          redo: undefined,
          clear: vi.fn(),
          onKeyDown: () => false,
          canEdit: true,
          server: {
            phase: 'ready',
            canSave: true,
            save: vi.fn(),
            backToDraft: vi.fn(),
            reload: vi.fn(),
            retry: vi.fn(),
            error: undefined,
            timeZone: 'Europe/Stockholm',
            confirmation: { revision: '17', placements: [repeatedHour] },
          },
        }}
      />
    </PresentationProvider>,
  );
  await userEvent.click(screen.getByText('Saved times for revision 17 (1)'));
  expect(screen.getByRole('listitem').textContent).toBe(
    `42.10: setup 25.10.2026 2:30 am CEST, run 25.10.2026 2:30 am CET, end 25.10.2026 3:00 am${label} (Europe/Stockholm)`,
  );
});

it('#95 summarizes the earliest setup and latest end regardless of placement order', () => {
  const earlier = {
    ...placement,
    jobOrderId: 'k',
    displayNumber: '41.10',
    setupStartAt: '2030-01-06T09:00:00Z',
    runStartAt: '2030-01-06T09:15:00Z',
    endAt: '2030-01-06T10:00:00Z',
  };
  for (const rows of [
    [placement, earlier],
    [earlier, placement],
  ]) {
    expect(saveAnnouncement(2, rows, 'Europe/Stockholm', DEFAULT_PRESENTATION)).toBe(
      `2 changes saved. Earliest setup 2030-01-06 10:00${label}, latest end 2030-01-08 02:15${label} (Europe/Stockholm). See Saved times for details.`,
    );
  }
});

it('#95 announces only the change count when a split returns no placements', () => {
  expect(saveAnnouncement(1, [], 'Europe/Stockholm', formats)).toBe('1 change saved.');
});

function drawer(
  errorCode: string,
  canSave = true,
  writing = false,
  splitStatus?: string,
  needsReservation = false,
  retry = vi.fn(),
  identity = {},
  conflicts: DraftConflict[] = [],
  rebase = vi.fn(),
) {
  const save = vi.fn(async () => true);
  render(
    <GanttDraftDrawer
      open
      onClose={vi.fn()}
      finalFocus={() => null}
      timeZone="UTC"
      machineName={() => 'Press'}
      draft={{
        runs: [],
        splits: splitStatus
          ? [
              {
                jobOrderId: 's',
                orderId: 'o',
                displayNumber: '42.20',
                newJobOrderId: 'new',
                baseVersion: 1,
                quantity: '12.5',
                status: splitStatus,
                ...identity,
              },
            ]
          : [],
        changes: [
          {
            jobOrderId: 'j',
            orderId: 'o',
            displayNumber: '42.10',
            equipment: 'press',
            to: { setupStartMs: 1, runStartMs: 2, endMs: 3 },
            reason: 'moved',
            ...((writing || errorCode === 'planning.job_order.past') && {
              status: 'STALE' as const,
            }),
            ...(needsReservation && { status: 'LOCK_LOST', holderIsMe: false }),
            ...identity,
          },
        ],
      }}
      history={{
        undo: undefined,
        redo: undefined,
        clear: vi.fn(),
        onKeyDown: () => false,
        canEdit: true,
        server: {
          phase: writing ? 'writing' : errorCode ? 'refused' : 'ready',
          rebase,
          canSave,
          save,
          backToDraft: vi.fn(),
          reload: vi.fn(),
          retry,
          error: !errorCode
            ? undefined
            : new CombinedGraphQLErrors({
                errors: [
                  {
                    message: 'Conflict',
                    extensions: {
                      errorCode,
                      details:
                        errorCode === 'planning.confirm_conflicts'
                          ? {
                              conflicts: [
                                { jobOrderId: 'j', kind: 'FROZEN', otherId: null },
                                { jobOrderId: 'j', kind: 'PAST', otherId: null },
                                { jobOrderId: 'j', kind: 'PRECEDENCE', otherId: 'missing-id' },
                                {
                                  jobOrderId: 'j',
                                  kind: 'OVERLAP',
                                  otherId: 'outside-draft',
                                  otherDisplayNumber: 'PRESS-42.1',
                                },
                              ],
                            }
                          : {
                              jobOrderId: 'j',
                              jobOrderIds: ['j'],
                              conflicts: [
                                {
                                  jobOrderId: 'j',
                                  reason: 'planning.job_order.machine_unavailable',
                                },
                                {
                                  jobOrderId: 'j',
                                  reason: 'planning.job_order.tool_unavailable',
                                },
                              ],
                            },
                    },
                  },
                ],
              }),
        },
      }}
      conflicts={conflicts}
      onCascadeFromHere={vi.fn()}
      onMoveBack={vi.fn()}
      onDiscardChange={vi.fn()}
      onSplitRun={vi.fn()}
    />,
    {
      wrapper: ({ children }) => (
        <PresentationProvider
          value={{
            timeZone: 'Europe/Stockholm',
            numberFormat: 'commaPoint',
            dateFormat: 'dmyDot',
            hourCycle: 'h12',
          }}
        >
          {children}
        </PresentationProvider>
      ),
    },
  );
  return save;
}

function missingJobs() {
  const gone = {
    productionOrderId: 'internal-order',
    baseVersion: 1,
    status: 'ROW_GONE',
    displayNumber: null,
    expiresAt: null,
    holderId: null,
    heldByOther: false,
    holderIsMe: false,
    takenAt: null,
    operationLocked: false,
    changedByName: null,
    holderName: null,
  };
  const move = {
    ...gone,
    ...placement,
    __typename: 'DraftChange' as const,
    equipmentId: 'internal-machine',
    plannedRunS: 7800,
    plannedSetupS: 1200,
    displayNumber: null,
  };
  const split = {
    ...gone,
    __typename: 'DraftSplit' as const,
    jobOrderId: 'internal-split',
    newJobOrderId: 'internal-new',
    quantity: '12',
  };
  return { move, split };
}

it('#1401 keeps move and split numbers after their plan page disappears and the draft reloads', async () => {
  const { move, split } = missingJobs();
  const saved = {
    __typename: 'ScheduleDraft' as const,
    version: 3,
    changes: [{ ...move, jobOrderId: 'jo-1003-10' }],
    splits: [{ ...split, jobOrderId: 'jo-1001-10' }],
  };
  const api = { read: async () => saved, replace: vi.fn(), commit: vi.fn() };
  const session = createServerDraft(api, 'pyr');
  await session.load();
  const plan = g1Snapshot();
  const empty: typeof plan = { ...plan, productionOrders: [] };
  const live = { session, connected: true, canSave: true, refresh: vi.fn() };
  const { result, rerender } = renderHook((page) => usePlanningDraft(page), {
    initialProps: empty,
    wrapper: ({ children }) => (
      <ShellProvider value={{ plant: 'pyr' }}>
        <PlantDraftContext.Provider value={live}>{children}</PlantDraftContext.Provider>
      </ShellProvider>
    ),
  });
  const labels = () => [
    result.current[0].changes[0]?.displayNumber,
    result.current[0].splits?.[0]?.displayNumber,
  ];
  expect(labels()).toEqual(['unavailable job 1', 'unavailable job 2']);
  rerender(plan);
  expect(labels()).toEqual(['1003.10', '1001.10']);
  rerender(empty);
  expect(labels()).toEqual(['1003.10', '1001.10']);
  await act(() => session.load(true));
  expect(labels()).toEqual(['1003.10', '1001.10']);
  expect(result.current[0].changes[0]?.from).toBeUndefined();
  expect(session.get().canUndo).toBe(false);
  expect(api.replace).not.toHaveBeenCalled();
});

it('#1385 distinguishes removed jobs on restore and announces each discard without losing the valid move', async () => {
  const { move, split } = missingJobs();
  const session = createServerDraft({
    read: async () => ({
      __typename: 'ScheduleDraft',
      version: 3,
      changes: [
        { ...move, jobOrderId: 'internal-first' },
        { ...move, jobOrderId: 'internal-second' },
        { ...move, jobOrderId: 'internal-numbered', displayNumber: '42.20' },
        { ...move, jobOrderId: 'internal-valid', displayNumber: '42.10', status: 'OK' },
      ],
      splits: [split],
    }),
    replace: vi.fn(),
    commit: vi.fn(),
  });
  await session.load();
  let { draft } = session.get();
  const view = () => (
    <GanttDraftDrawer
      open
      onClose={vi.fn()}
      finalFocus={() => null}
      timeZone="UTC"
      machineName={(code) => code ?? 'Unknown'}
      draft={draft}
      history={{
        undo: undefined,
        redo: undefined,
        clear: vi.fn(),
        canEdit: true,
        onKeyDown: () => false,
        server: {
          phase: 'ready',
          canSave: true,
          save: session.save,
          rebase: vi.fn(),
          reload: vi.fn(),
          retry: vi.fn(),
          backToDraft: vi.fn(),
          error: undefined,
        },
      }}
      conflicts={[]}
      onCascadeFromHere={vi.fn()}
      onMoveBack={vi.fn()}
      onDiscardChange={(id) => {
        draft = discardChange(draft, id);
        rerender(view());
      }}
      onSplitRun={vi.fn()}
    />
  );
  const { rerender } = render(view());
  const save = await screen.findByRole('button', { name: 'Save changes' });
  expect(document.body.textContent).not.toMatch(/internal-|ROW_GONE/);
  expect(screen.getAllByText('Job removed or cancelled')).toHaveLength(4);
  expect(screen.queryByRole('button', { name: /Reapply/ })).toBeNull();
  for (const label of [
    'move of unavailable job 1',
    'move of unavailable job 2',
    'move of 42.20',
    'split of unavailable job 3',
  ]) {
    expect(save.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: `Discard ${label}` }));
    await waitFor(() =>
      expect(document.getElementById('announcer-polite')?.textContent).toBe(`Discarded ${label}.`),
    );
  }
  expect(screen.getByRole('button', { name: 'Discard move of 42.10' })).toBeTruthy();
  expect(save.getAttribute('aria-disabled')).toBe('false');
});

it('#1384 keeps focus in the drawer without Undo and leaves later refreshes alone', async () => {
  const user = userEvent.setup();
  const split = {
    jobOrderId: 's',
    orderId: 'o',
    displayNumber: '42.20',
    newJobOrderId: 'new',
    baseVersion: 1,
    quantity: '12.5',
  };
  const draft: GanttDraft = { runs: [], changes: [], splits: [split] };
  const empty = { ...draft, splits: [] };
  const view = (current: GanttDraft) => (
    <GanttDraftDrawer
      open
      onClose={vi.fn()}
      finalFocus={() => null}
      timeZone="UTC"
      machineName={() => 'Press'}
      draft={current}
      history={{
        undo: undefined,
        redo: undefined,
        clear: vi.fn(),
        canEdit: true,
        onKeyDown: () => false,
      }}
      conflicts={[]}
      onCascadeFromHere={vi.fn()}
      onMoveBack={vi.fn()}
      onDiscardChange={() => rerender(view(empty))}
      onSplitRun={vi.fn()}
    />
  );
  const { rerender } = render(view(draft));
  const discard = await screen.findByRole('button', { name: 'Discard split of 42.20' });
  discard.focus();
  await user.keyboard('{Enter}');
  expect(await screen.findByText('No changes in your draft')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'My draft' }));
  await waitFor(() =>
    expect(document.getElementById('announcer-polite')?.textContent).toBe(
      'Discarded split of 42.20.',
    ),
  );
  const redo = screen.getByRole('button', { name: 'Redo' });
  redo.focus();
  rerender(view(draft));
  expect(document.activeElement).toBe(redo);
});

it('E07-S05 offers discard instead of move actions for a split last-piece conflict', async () => {
  drawer('', true, false, 'OK', false, vi.fn(), {}, [
    {
      code: 'LAST_PIECE',
      orderId: 'o',
      rows: ['42.10', '42.20'],
      draftRow: 's',
      laterRow: 's',
      text: '42.20 ends before the last piece of 42.10',
    },
  ]);
  expect(await screen.findByText(/42.20 ends before/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Discard split of 42.20' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Move back' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cascade from here' })).toBeNull();
});

it('#1200 shows who reserved each move and split and when the reservation began', async () => {
  drawer('', true, false, 'LOCK_LOST', true, vi.fn(), {
    heldByOther: true,
    holderName: 'Planner B',
    takenAt: '2030-01-07T07:15:00Z',
  });
  expect(
    await screen.findAllByText('Reserved by Planner B since 07.01.2030 7:15 am UTC'),
  ).toHaveLength(2);
});

it('#1200 uses a generic holder when the name is hidden', async () => {
  drawer('', true, false, 'LOCK_LOST', true, vi.fn(), { heldByOther: true, holderName: null });
  expect(await screen.findAllByText('Reserved by another planner')).toHaveLength(2);
});

it('#95 shows the planning writer but withholds Reapply while another planner holds the order', async () => {
  drawer('', true, false, 'STALE', false, vi.fn(), {
    status: 'STALE',
    changedByName: 'Planner C',
    heldByOther: true,
  });
  expect(await screen.findAllByText('Planning fields changed by Planner C')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Reapply to latest job' })).toBeNull();
});

it('#1200 explains a hard lock and hides reapply until unlock', async () => {
  drawer('', true, true, 'STALE', false, vi.fn(), { operationLocked: true });
  expect(await screen.findAllByText('Operation locked')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Reapply to latest job' })).toBeNull();
});

it('E07-S04 requires a released split reservation to be taken again before Save', async () => {
  drawer('', true, false, 'LOCK_LOST');
  const button = await screen.findByRole('button', { name: 'Save changes' });
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(
    document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
  ).toContain('Extend lock');
});

it('E08-S08 shows how much will split into an unplaced job and prevents saving stale splits', async () => {
  const save = drawer('', true, false, 'STALE');
  const line = await screen.findByRole('list', { name: 'Job splits' });
  expect(line.textContent).toContain('Split 12.5 from 42.20 into a new unplaced job');
  expect(line.textContent).toContain('STALE');
  expect(line.textContent).toContain('Job changed since you drafted it');
  expect(line.textContent).toContain('Load the order on the board or Gantt');
  expect(screen.queryByRole('button', { name: /Reapply split/ })).toBeNull();
  const button = screen.getByRole('button', { name: 'Save changes' });
  expect(button.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(button);
  expect(save).not.toHaveBeenCalled();
});

const review = { version: 7, quantity: '12.500001', remaining: '0.000001' };

it('#95 shows both quantities before explicitly reapplying the reviewed split', async () => {
  const rebase = vi.fn();
  const save = drawer('', true, false, 'STALE', false, vi.fn(), { review }, [], rebase);
  const line = await screen.findByRole('list', { name: 'Job splits' });
  expect(line.textContent).toContain(
    'Planned quantity: 12.500001. Remaining after split: 0.000001.',
  );
  expect(rebase).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reapply split of 42.20' }));
  expect(rebase).toHaveBeenCalledWith(
    's',
    expect.objectContaining({ review, newJobOrderId: 'new' }),
  );
  expect(save).not.toHaveBeenCalled();
});

it('#95 explains why a split that leaves nothing cannot be reapplied', async () => {
  drawer('', true, false, 'STALE', false, vi.fn(), { review: { version: 7, quantity: '12.5' } });
  expect((await screen.findByRole('list', { name: 'Job splits' })).textContent).toContain(
    'Planned quantity: 12.5. Discard this split and choose a smaller quantity.',
  );
  expect(screen.queryByRole('button', { name: /Reapply split/ })).toBeNull();
});

it.each([
  ['autosave', '', true, true],
  ['elapsed move', 'planning.job_order.past', false, true],
  ['missing permission', '', false, false],
] as const)('#95 disables split reapply during %s', async (_, code, writing, canSave) => {
  drawer(code, canSave, writing, 'STALE', false, vi.fn(), { review });
  expect(
    (await screen.findByRole('button', { name: /Reapply split/ })).hasAttribute('disabled'),
  ).toBe(true);
});

it('offers Extend lock alongside the conflict review after a transfer expires', async () => {
  const retry = vi.fn();
  drawer('planning.confirm_conflicts', true, false, undefined, true, retry);
  expect(screen.getByRole('dialog').textContent).toContain('Inside the frozen window');
  await userEvent.click(screen.getByRole('button', { name: 'Extend lock' }));
  expect(retry).toHaveBeenCalledOnce();
});

it('ADR0089 names the elapsed move and explains how to correct it before Save', async () => {
  const save = drawer('planning.job_order.past');
  const button = await screen.findByRole('button', { name: 'Save changes' });
  expect(button.getAttribute('aria-disabled')).toBe('true');
  await userEvent.click(button);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog').textContent).not.toContain('Ready to save');
  expect(screen.getByRole('dialog').textContent).toContain(
    'Draft not synced. The setup start for 42.10 has passed. Move it to now or later, undo it or discard the change.',
  );
  expect(screen.queryByRole('button', { name: 'Retry autosave' })).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Reapply to latest job' }).hasAttribute('disabled'),
  ).toBe(true);
  expect(screen.getByRole('button', { name: 'Discard draft' }).hasAttribute('disabled')).toBe(
    false,
  );
});

it('explains how to reserve a released order again before Save', async () => {
  const save = drawer('', true, false, undefined, true);
  const button = screen.getByRole('button', { name: 'Save changes' });
  expect(button.getAttribute('aria-disabled')).toBe('true');
  expect(
    document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
  ).toContain('Extend lock');
  await userEvent.click(button);
  expect(save).not.toHaveBeenCalled();
});

it('disables Reapply while autosave writes the draft', async () => {
  drawer('', true, true);
  const button = await screen.findByRole('button', { name: 'Reapply to latest job' });
  expect(button.hasAttribute('disabled')).toBe(true);
});

it('DR2 permits a confirmed conflict only with a reason', async () => {
  const save = drawer('planning.confirm_conflicts');
  const button = await screen.findByRole('button', { name: 'Save changes' });
  const review = screen.getByRole('dialog').textContent;
  expect(review).toContain('42.10: Inside the frozen window');
  expect(review).toContain('42.10: Machine overlap with PRESS-42.1');
  expect(review).toContain('42.10: Starts in the past');
  expect(review).toContain('42.10: Operation sequence conflict with another job');
  expect(review).not.toContain('missing-id');
  expect(review).not.toContain('outside-draft');
  await userEvent.click(button);
  expect(save).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText('Reason'), 'Rush order');
  await userEvent.click(button);
  expect(save).toHaveBeenCalledWith('Rush order');
});

it('DR4 warns before expiry and only extends the lock on request', async () => {
  const retry = vi.fn();
  render(
    <DraftNotice
      draft={{
        runs: [],
        changes: [
          {
            jobOrderId: 'j',
            orderId: 'o',
            displayNumber: '42.10',
            equipment: 'press',
            to: { setupStartMs: 1, runStartMs: 2, endMs: 3 },
            reason: 'moved',
            status: 'OK',
            expiresAt: new Date(Date.now() + 30000).toISOString(),
          },
          {
            jobOrderId: 'other',
            orderId: 'other-order',
            displayNumber: '43.10',
            equipment: 'press',
            to: { setupStartMs: 4, runStartMs: 5, endMs: 6 },
            reason: 'moved',
            status: 'LOCK_LOST',
            heldByOther: true,
          },
        ],
      }}
      history={{
        undo: undefined,
        redo: undefined,
        clear: vi.fn(),
        onKeyDown: () => false,
        canEdit: true,
        server: {
          phase: 'ready',
          canSave: true,
          save: vi.fn(),
          backToDraft: vi.fn(),
          reload: vi.fn(),
          retry,
          error: undefined,
        },
      }}
    />,
  );
  expect(screen.getByText(/Another planner holds/)).toBeTruthy();
  expect(screen.getByText(/expires in less than a minute/)).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(
    await screen.findByText(/expires in less than a minute/, { selector: '#announcer-polite' }),
  ).toBeTruthy();
  expect(retry).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Extend lock' }));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('DR2 identifies the conflicting job without offering to override it', async () => {
  const save = drawer('planning.schedule_conflict');
  expect((await screen.findByRole('dialog')).textContent).toContain('42.10: Machine unavailable');
  expect(screen.getByRole('dialog').textContent).toContain('42.10: Tool unavailable');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Reason')).toBeNull();
});

it('requires a reload before saving when the reviewed conflicts disappeared', async () => {
  const save = drawer('planning.review_changed');
  expect((await screen.findByRole('dialog')).textContent).toContain('Reload the draft');
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Reason')).toBeNull();
});

it('DR1 a planner with lock permission alone cannot commit the draft', async () => {
  const save = drawer('', false);
  const button = await screen.findByRole('button', { name: 'Save changes' });
  await userEvent.click(button);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText('You need permission to schedule job orders.')).toBeTruthy();
});
