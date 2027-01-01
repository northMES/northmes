// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { g1 } from '@northmes/planning-domain';
import { cleanup, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import {
  axisGaps,
  rowShading,
} from '../../../src/modules/planning/timeline/availability-shading.ts';
import { findGantt, renderGanttRoute, sourceOf } from './gantt-fixtures.tsx';

afterEach(cleanup);

/** The block of a job order, by its id in the fixture. */
function blockOf(gantt: HTMLElement, id: string): HTMLElement {
  const block = gantt.querySelector<HTMLElement>(`[data-block="${id}"]`);
  if (block === null) throw new Error(`No block ${id}`);
  return block;
}

describe('the block of a job order row (plan 18, Blocks across closed time)', () => {
  it('GT7 #895 keeps Saturday overtime open only on Mill 1 and shades its maintenance', async () => {
    const snapshot = g1Snapshot({
      ...g1,
      calendar: {
        ...g1.calendar,
        deviations: [
          {
            kind: 'overtime',
            startsLocal: '2026-11-07T06:00',
            endsLocal: '2026-11-07T10:00',
            equipment: ['MILL1'],
          },
          {
            kind: 'nonWorking',
            startsLocal: '2026-11-07T06:30',
            endsLocal: '2026-11-07T07:30',
            equipment: ['MILL1'],
            reason: 'Maintenance',
          },
        ],
      },
    });
    const range = { fromMs: Date.UTC(2026, 10, 1), toMs: Date.UTC(2026, 10, 16) };
    const gaps = axisGaps(snapshot.calendar, snapshot.plant.timeZone, range);
    const closed = rowShading(snapshot.calendar, snapshot.plant.timeZone, range);
    const jobs = snapshot.productionOrders.flatMap((order) => order.jobOrders);
    expect(jobs.find((job) => job.id === 'jo-1006-10')?.placement?.segments).toContainEqual({
      fromMs: Date.UTC(2026, 10, 7, 5),
      toMs: Date.UTC(2026, 10, 7, 5, 30),
    });
    for (const job of jobs) {
      const blocked = [...gaps, ...closed(job.equipment)];
      for (const segment of job.placement?.segments ?? []) {
        expect(
          blocked.filter((w) => w.fromMs < segment.toMs && w.toMs > segment.fromMs),
          job.id,
        ).toEqual([]);
      }
    }

    renderGanttRoute({ zoom: 'week', from: '2026-11-02' }, sourceOf(snapshot));
    const gantt = await findGantt();
    const shaded = (id: string, hour: number, minute: number) => {
      const row = blockOf(gantt, id).closest('[role="row"]');
      if (!row) throw new Error(`Missing row for ${id}`);
      const at = Date.UTC(2026, 10, 7, hour, minute);
      return [...row.querySelectorAll<HTMLElement>('[data-shading]')].some(
        (node) => Number(node.dataset.fromMs) <= at && at < Number(node.dataset.toMs),
      );
    };
    expect(shaded('jo-1006-10', 5, 15)).toBe(false);
    expect(shaded('jo-1006-10', 6, 0)).toBe(true);
    expect(shaded('jo-1006-10', 6, 45)).toBe(false);
    expect(shaded('jo-1001-10', 5, 15)).toBe(true);
    // At week zoom the half hour before maintenance occupies eight pixels, not
    // a fraction of the six-pixel weekend gap.
    const mill = blockOf(gantt, 'jo-1006-10').closest('[role="row"]');
    const before = mill?.querySelector<HTMLElement>(
      `[data-to-ms="${Date.UTC(2026, 10, 7, 5)}"][data-shading]`,
    );
    const stop = mill?.querySelector<HTMLElement>(
      `[data-from-ms="${Date.UTC(2026, 10, 7, 5, 30)}"][data-shading]`,
    );
    expect(
      Number.parseFloat(stop?.style.left ?? '') -
        Number.parseFloat(before?.style.left ?? '') -
        Number.parseFloat(before?.style.width ?? ''),
    ).toBeCloseTo(8);
    const cnc = blockOf(gantt, 'jo-1001-10').closest('[role="row"]');
    expect(
      cnc?.querySelector(`[data-shading="gap"][data-to-ms="${Date.UTC(2026, 10, 7, 5)}"]`),
    ).not.toBeNull();
  });

  it('GT7 draws 1006.10 as one block with one hollow segment from Fri 15:00 to Mon 06:00', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();

    const block = blockOf(gantt, 'jo-1006-10');
    expect(block.getAttribute('aria-label')?.replaceAll(' CET', '')).toBe(
      '1006.10 Mill, Shaft 8, 600 pcs, Mill 1, 2026-11-06 13:00 to 2026-11-09 07:00, setup 0 min, run 3 h, planned',
    );
    const hollows = block.querySelectorAll('[data-hollow]');
    expect(hollows).toHaveLength(1);
    expect(hollows[0]?.getAttribute('data-from-ms')).toBe(String(Date.UTC(2026, 10, 6, 14, 0)));
    expect(hollows[0]?.getAttribute('data-to-ms')).toBe(String(Date.UTC(2026, 10, 9, 5, 0)));
    expect(blockOf(gantt, 'jo-1002-10').querySelectorAll('[data-hollow]')).toHaveLength(0);
  });

  it('GT7 #882 keeps inline text readable over a hollow segment on the order color, palette 6 for 1006', async () => {
    renderGanttRoute({ zoom: 'day', from: '2026-11-06' });
    const gantt = await findGantt();

    const block = blockOf(gantt, 'jo-1006-10');
    expect(block.querySelectorAll('[data-hollow]')).toHaveLength(1);
    expect(block.style.background).toBe('var(--palette-6)');
    const texts = block.querySelectorAll<HTMLElement>('[data-block-text]');
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(text.style.background, text.textContent ?? '').toBe('var(--palette-6)');
    }
    expect(block.querySelector('[data-block-text]')?.textContent).toBe('1006.10 Shaft 8');
  });

  it('GT1 #893 shows the setup segment and names setup and run', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();

    const withSetup = blockOf(gantt, 'jo-1004-10');
    const setup = withSetup.querySelector<HTMLElement>('[data-setup]');
    expect(Number.parseFloat(setup?.style.width ?? '0')).toBeGreaterThan(0);
    expect(withSetup.querySelector('[data-setup-hatch]')).toBeNull();
    expect(withSetup.getAttribute('aria-label')).toContain('setup 30 min, run 10 h');
    expect(blockOf(gantt, 'jo-1006-10').querySelector('[data-setup]')).toBeNull();
  });

  it('GT1 #893 labels a narrow job outside its span at four weeks', async () => {
    renderGanttRoute({ zoom: '4weeks', from: '2026-11-02' });
    const gantt = await findGantt();

    const block = blockOf(gantt, 'jo-1001-10');
    expect(Number.parseFloat(block.style.width)).toBeLessThan(66);
    const label = gantt.querySelector<HTMLElement>('[data-outside-label="jo-1001-10"]');
    expect(label?.textContent).toContain('1001.10 Bracket L');
    expect(block.contains(label ?? null)).toBe(false);
  });

  it('GT7 opens the hover card on hover with both durations, "3 h working" and "66 h elapsed"', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();

    await userEvent.hover(blockOf(gantt, 'jo-1006-10'));

    const card = await screen.findByRole('tooltip');
    expect(within(card).getByText('3 h working')).toBeTruthy();
    expect(within(card).getByText('66 h elapsed')).toBeTruthy();
    expect(within(card).getByText(/^2026-11-06 13:00( CET)?$/)).toBeTruthy();
    expect(within(card).getByText('4 hold')).toBeTruthy();
  });

  it('GT1 names a locked operation and a late order on their blocks', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02' });
    const gantt = await findGantt();

    expect(blockOf(gantt, 'jo-1002-10').getAttribute('aria-label')).toContain(', locked');
    expect(blockOf(gantt, 'jo-1003-20').getAttribute('aria-label')).toContain(
      'released from 1003.10 at Wed 4 Nov 12:45, starts on time, late by 15 h 15 min',
    );
    expect(blockOf(gantt, 'jo-1002-10').getAttribute('data-states')).toBe('locked');
  });

  // The 3 px bar the selected mark draws, and the D1 block text in pure black in both themes, are
  // read from computed style in e2e/design-rules.spec.ts.
  it('GT1 marks every block of the selected order as selected, which draws the 3 px selection bar', async () => {
    renderGanttRoute({ zoom: 'week', from: '2026-11-02', order: 'po-1001' });
    const gantt = await findGantt();

    expect(blockOf(gantt, 'jo-1001-10').getAttribute('data-selected')).toBe('true');
    expect(blockOf(gantt, 'jo-1001-20').getAttribute('data-selected')).toBe('true');
    expect(blockOf(gantt, 'jo-1003-10').getAttribute('data-selected')).toBeNull();
  });
});

describe("plan 18's zoom rules on the ladder (ADR 0089, Zoom levels)", () => {
  it('drops a hollow segment under 2 px at Year, as at Week and 4 weeks, and keeps it at Day', async () => {
    // 1001.20 waits through the lunch break, 11:00 to 11:30 on Wed 4 Nov: 0.075 px at Year.
    const lunch = String(Date.UTC(2026, 10, 4, 10, 0));
    renderGanttRoute({ zoom: 'year', from: '2026-11-01' });
    const year = await findGantt();
    const atYear = [...blockOf(year, 'jo-1001-20').querySelectorAll('[data-hollow]')];
    expect(atYear.map((hollow) => hollow.getAttribute('data-from-ms'))).not.toContain(lunch);
    cleanup();

    renderGanttRoute({ zoom: 'day', from: '2026-11-04' });
    const day = await findGantt();
    const atDay = [...blockOf(day, 'jo-1001-20').querySelectorAll('[data-hollow]')];
    expect(atDay.map((hollow) => hollow.getAttribute('data-from-ms'))).toContain(lunch);
  });
});
