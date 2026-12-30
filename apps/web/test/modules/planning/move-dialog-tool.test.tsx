// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { MoveDialog } from '../../../src/modules/planning/components/move-dialog/move-dialog.tsx';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  buildGanttRows,
  jobOrderRowsOf,
} from '../../../src/modules/planning/screens/gantt/gantt-rows.ts';

afterEach(cleanup);

function openMove(setupStartMs: number, toolId: string | null = null) {
  const base = g1Snapshot();
  const snapshot = {
    ...base,
    nowMs: Date.UTC(2026, 9, 30),
    plant: { ...base.plant, timeZone: 'America/New_York' },
    productionOrders: base.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((job) =>
        job.id === 'jo-1001-10' && job.placement
          ? {
              ...job,
              placement: { ...job.placement, setupStartMs },
              toolId,
              tools: [{ toolId: 'die', code: 'D', name: 'Die', piecesPerCycle: null }],
            }
          : job,
      ),
    })),
  };
  const row = buildGanttRows(snapshot)
    .flatMap(jobOrderRowsOf)
    .find((each) => each.id === 'jo-1001-10');
  if (!row) throw new Error('Missing fixture job');
  const onMove = vi.fn();
  const dialog = (
    choices: typeof row.jobOrder.tools | null = row.jobOrder.tools,
    savedTool = toolId,
    version = 1,
    job = row.jobOrder,
  ) => (
    <MoveDialog
      open
      canMove
      row={{
        ...row,
        jobOrder: { ...job, tools: choices ?? undefined, toolId: savedTool, version },
      }}
      snapshot={snapshot}
      stepMs={60000}
      presetLabel="Day"
      machineName={(code) => code}
      onMove={onMove}
      onCancel={vi.fn()}
      finalFocus={() => null}
    />
  );
  const view = render(dialog());
  return {
    user: userEvent.setup(),
    onMove,
    changeSavedTool: (savedTool: string | null) => view.rerender(dialog(undefined, savedTool, 2)),
    changePlacement: (field: 'machine' | 'start') => {
      const { placement } = row.jobOrder;
      if (!placement) throw new Error('Expected a placed job');
      view.rerender(
        dialog(undefined, toolId, 2, {
          ...row.jobOrder,
          ...(field === 'machine'
            ? { equipment: 'CNC2' }
            : {
                placement: { ...placement, setupStartMs: setupStartMs + 60000 },
              }),
        }),
      );
    },
    refresh: (choices?: typeof row.jobOrder.tools | null) => view.rerender(dialog(choices)),
  };
}

it.each(['machine', 'start'] as const)(
  'does not undo a concurrent %s change with a tool edit',
  async (field) => {
    const { user, changePlacement, onMove } = openMove(Date.parse('2026-11-03T10:30Z'));
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Tool' }), 'die');
    changePlacement(field);
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(onMove).not.toHaveBeenCalled();
    const notice = screen.getByText(/Reopen Move/, { selector: 'p' });
    expect(notice.closest('[role="alert"],[aria-live]')).toBeNull();
    await screen.findByText(/Reopen Move/, { selector: '#announcer-assertive' });
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Tool' }).value).toBe('die');
  },
);

it('keeps the edited start without restoring a tool another planner cleared', async () => {
  const { user, changeSavedTool, onMove } = openMove(Date.parse('2026-11-03T10:30Z'), 'die');
  const start = await screen.findByRole('textbox', { name: /Start, plant time/ });
  await user.clear(start);
  await user.type(start, '2026-11-03 09:00');
  changeSavedTool(null);
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Tool' }).value).toBe('');
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(onMove).toHaveBeenCalledWith('CNC1', Date.parse('2026-11-03T14:00Z'), null);
});

it('#1241 clears a local tool after a choice overflow without losing the edited start or machine', async () => {
  const { user, onMove, refresh } = openMove(Date.parse('2026-11-03T10:30Z'));
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Tool' }), 'die');
  await user.click(screen.getByRole('radio', { name: 'CNC2' }));
  const start = screen.getByRole('textbox', { name: /Start, plant time/ });
  await user.clear(start);
  await user.type(start, '2026-11-03 09:00');
  refresh(null);
  expect(document.activeElement).toBe(start);
  const tool = screen.getByRole('combobox', { name: 'Tool' });
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(onMove).not.toHaveBeenCalled();
  await user.selectOptions(tool, '');
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(onMove).toHaveBeenCalledWith('CNC2', Date.parse('2026-11-03T14:00Z'), null);
});

it('#1241 keeps a saved tool protected when a refresh omits choices', async () => {
  const { refresh } = openMove(Date.parse('2026-11-03T10:30Z'), 'die');
  await screen.findByRole('combobox', { name: 'Tool' });
  refresh(null);
  expect(screen.queryByRole('combobox', { name: 'Tool' })).toBeNull();
  refresh();
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Tool' }).value).toBe('die');
});

it('#1240 announces a lost tool without moving focus and keeps the choice recoverable', async () => {
  const { user, onMove, refresh } = openMove(Date.parse('2026-11-03T10:30Z'));
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Tool' }), 'die');
  const start = screen.getByRole('textbox', { name: /Start, plant time/ });
  await user.click(start);
  refresh([]);
  await screen.findByText('Choose an active tool or select No tool.', {
    selector: '#announcer-assertive',
  });
  expect(document.activeElement).toBe(start);
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Tool' }).value).toBe('die');
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(onMove).not.toHaveBeenCalled();
  refresh();
  expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Tool' }).value).toBe('die');
});

it.each(['2026-11-03T10:30:45.123Z', '2026-11-01T06:30:00Z'])(
  'keeps the original instant %s until Start is edited',
  async (instant) => {
    const original = Date.parse(instant);
    const { user, onMove } = openMove(original);
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Tool' }), 'die');
    const submit = screen.getByRole('button', { name: 'Move' });
    await user.click(submit);
    expect(onMove).toHaveBeenCalledWith('CNC1', original, 'die');
    const start = screen.getByRole('textbox', { name: /Start, plant time/ });
    await user.clear(start);
    await user.type(start, '2026-11-03 09:00');
    await user.click(submit);
    expect(onMove).toHaveBeenLastCalledWith('CNC1', Date.parse('2026-11-03T14:00Z'), 'die');
  },
);

it('links the error summary to the unavailable tool', async () => {
  const { user, onMove } = openMove(Date.parse('2026-11-03T10:30Z'), 'removed');
  await user.click(await screen.findByRole('button', { name: 'Move' }));
  expect(onMove).not.toHaveBeenCalled();
  const summary = screen.getByRole('group', { name: '1 field needs attention' });
  await user.click(within(summary).getByRole('link', { name: 'Tool' }));
  expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Tool' }));
});
