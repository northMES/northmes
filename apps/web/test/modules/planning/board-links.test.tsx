// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { cellsOf } from '../../../src/modules/planning/screens/board/board-cells.ts';
import { BoardLinks } from '../../../src/modules/planning/screens/board/board-links.tsx';
import { boardModelOf } from '../../../src/modules/planning/screens/board/board-rows.ts';
import { createTimeScale } from '../../../src/modules/planning/timeline/time-scale.ts';

afterEach(cleanup);

function draw(from: string, to: string, widthPx: number, snapshot = g1Snapshot()) {
  const range = { fromMs: Date.parse(from), toMs: Date.parse(to) };
  const scale = createTimeScale({
    range,
    widthPx,
    zoom: 'hours',
    timeZone: snapshot.plant.timeZone,
  });
  const machines = boardModelOf(snapshot, range).groups.flatMap((group) => group.machines);
  const lanes = new Map(
    machines.map((machine, i) => [
      machine.equipment.code,
      { cells: cellsOf(machine.blocks, scale), centerRem: i * 2.5 + 1.25 },
    ]),
  );
  return render(
    <BoardLinks orderId="po-1001" snapshot={snapshot} scale={scale} lanes={lanes} heightRem={10} />,
  ).container;
}

it('E08-S05 keeps the lead across the buffer with both blocks culled and drops it outside', () => {
  // 1001.10 ends at 07:00 UTC, 1001.20 starts at 08:00 UTC.
  const crossing = draw('2026-11-04T07:15Z', '2026-11-04T07:45Z', 120);
  expect(crossing.querySelector('[data-lead]')?.getAttribute('d')).toBe('M-60 20 L180 20');
  const outside = draw('2026-11-04T08:01Z', '2026-11-04T08:31Z', 120);
  expect(outside.querySelector('[data-link]')).toBeNull();
});
