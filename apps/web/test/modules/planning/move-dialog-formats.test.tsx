// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { PlantPresentation } from '@northmes/contracts/format';
import { PresentationProvider } from '@northmes/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { MoveDialog } from '../../../src/modules/planning/components/move-dialog/index.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  buildGanttRows,
  jobOrderRowsOf,
} from '../../../src/modules/planning/screens/gantt/gantt-rows.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const formats: PlantPresentation = {
  dateFormat: 'dmySlash',
  hourCycle: 'h12',
  numberFormat: 'spaceComma',
  timeZone: 'UTC',
};

async function openMove(snapshot = g1Snapshot()) {
  const row = buildGanttRows(snapshot)
    .flatMap(jobOrderRowsOf)
    .find((each) => each.id === 'jo-1001-10');
  if (!row) throw new Error('Missing fixture job');
  const onMove = vi.fn();
  const dialog = (value: PlantPresentation) => (
    <PresentationProvider value={value}>
      <MoveDialog
        open
        canMove
        row={row}
        snapshot={snapshot}
        stepMs={14_400_000}
        presetLabel="Week"
        machineName={(code) => code}
        onMove={onMove}
        onCancel={vi.fn()}
        finalFocus={() => null}
      />
    </PresentationProvider>
  );
  const view = render(dialog(formats));
  const start = await screen.findByRole<HTMLInputElement>('textbox', {
    name: 'Start, plant time (CET)',
  });
  return {
    start,
    onMove,
    user: userEvent.setup(),
    refresh: (value: PlantPresentation) => view.rerender(dialog(value)),
  };
}

it('#1396 steps and previews in the plant formats and the example plan zone', async () => {
  const { start, user } = await openMove();
  expect(start.value).toBe('03/11/2026 11:30 am');
  await user.click(screen.getByRole('button', { name: 'Start 4 h later' }));
  expect(start.value).toBe('04/11/2026 6:00 am');
  expect(
    screen.getByRole('radio', {
      name: /CNC1/,
      description: /Ends 04\/11\/2026 12:15 pm Overlaps 1003.10 Gear blank 32, until 12:45 pm/,
    }),
  ).toBeTruthy();
});

it.each([
  ['TIME2', '25/10/2026 2:30 am', '2026-10-25T00:30Z'],
  ['TIME1', '28/03/2027 2:30 am', '2027-03-28T01:00Z'],
])('%s Move resolves Stockholm start %s to %s', async (_, text, instant) => {
  const { start, user, onMove } = await openMove({
    ...g1Snapshot(),
    nowMs: Date.parse('2026-10-24T00:00Z'),
  });
  await user.clear(start);
  await user.paste(text);
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(onMove).toHaveBeenCalledWith('CNC1', Date.parse(instant));
});

it.each([
  ['2026-11-03T10:30:45.123Z', '03/11/2026 11:30 am'],
  ['2026-10-25T01:30:45.123Z', '25/10/2026 2:30 am'],
])('#1396 keeps the exact instant %s when only the machine changes', async (instant, text) => {
  const snapshot = g1Snapshot();
  const setupStartMs = Date.parse(instant);
  const { start, user, onMove } = await openMove({
    ...snapshot,
    nowMs: Date.parse('2026-10-24T00:00Z'),
    productionOrders: snapshot.productionOrders.map((order) => ({
      ...order,
      jobOrders: order.jobOrders.map((job) =>
        job.id === 'jo-1001-10' && job.placement
          ? { ...job, placement: { ...job.placement, setupStartMs } }
          : job,
      ),
    })),
  });
  expect(start.value).toBe(text);
  await user.click(screen.getByRole('radio', { name: 'CNC2' }));
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(onMove).toHaveBeenCalledWith('CNC2', setupStartMs);
});

it('#1396 checks an ISO start against the live clock and gives the next minute in plant time', async () => {
  const { fixture: _fixture, ...live } = g1Snapshot();
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-02T10:00Z'));
  const { start, user, onMove } = await openMove(live);
  await user.clear(start);
  await user.paste('2026-11-02 11:15');
  now.mockReturnValue(Date.parse('2026-11-02T10:15:01Z'));
  await user.click(screen.getByRole('button', { name: 'Move' }));
  expect(screen.getByText(/Enter a start at or after 02\/11\/2026 11:16 am\./)).toBeTruthy();
  expect(onMove).not.toHaveBeenCalled();
});

it('#1396 keeps a partially typed live start in the opening formats after a refresh', async () => {
  const { fixture: _fixture, ...live } = g1Snapshot();
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-02T10:00Z'));
  const { start, user, refresh, onMove } = await openMove(live);
  await user.clear(start);
  await user.type(start, '04/11/2026 1:15');
  refresh({ ...formats, dateFormat: 'mdySlash', hourCycle: 'h23' });
  expect(document.activeElement).toBe(start);
  await user.keyboard(' pm');
  screen.getByRole('button', { name: 'Move' }).focus();
  await user.keyboard('{Enter}');
  expect(onMove).toHaveBeenCalledWith('CNC1', Date.parse('2026-11-04T12:15Z'));
});

it.each(['31/11/2026 1:15 pm', '04/11/2026 13:15 pm'])(
  '#1396 refuses %s with the plant date and clock hint and keeps the last preview',
  async (invalid) => {
    const { user, start, onMove } = await openMove();
    await user.clear(start);
    await user.paste(invalid);
    await user.click(screen.getByRole('button', { name: 'Move' }));
    expect(start.getAttribute('aria-invalid')).toBe('true');
    expect(onMove).not.toHaveBeenCalled();
    expect(
      screen.getByRole('radio', {
        name: /CNC1/,
        description: 'Ends 04/11/2026 8:00 am Overlaps none',
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole('textbox', {
        description:
          /Enter a date and time like 03\/11\/2026 11:30 am\..*DD\/MM\/YYYY.*2:05 pm or 14:05/,
      }),
    ).toBe(start);
  },
);
