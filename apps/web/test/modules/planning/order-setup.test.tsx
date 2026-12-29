// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { g1, g1Pages } from '@northmes/planning-domain';
import { cleanup, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { createEnteredOrdersStore } from '../../../src/modules/planning/entered-orders-store.ts';
import { g1Snapshot, g1Week, snapshotSource } from '../../../src/modules/planning/gantt-data-g1.ts';
import { effectivePlanningRules } from '../../../src/modules/planning/planning-rules.ts';
import {
  findGantt,
  plant,
  renderGanttRoute,
  renderPlanningAt,
  sourceOf,
} from './gantt-fixtures.tsx';

afterEach(cleanup);

describe('changing plant setup around an existing production order', () => {
  it.each([
    { operations: [], message: /Add an operation/ },
    {
      operations: [{ sequence: 10, name: 'Polish', allowedEquipment: ['CNC1'] }],
      message: /Set the rates for Polish/,
    },
  ])(
    'keeps the form open when release needs more setup: $message',
    async ({ operations, message }) => {
      const entered = createEnteredOrdersStore();
      const snapshot = g1Snapshot(g1, g1Week, {
        ...g1Pages,
        routings: [{ article: 'Gear blank 32', version: 3, operations }],
      });
      renderPlanningAt(
        planningLinks.orders.new({ plant }).href,
        sourceOf(snapshot),
        undefined,
        undefined,
        entered,
      );
      await userEvent.selectOptions(
        await screen.findByRole('combobox', { name: 'Article' }),
        'Gear blank 32',
      );
      await userEvent.type(screen.getByRole('textbox', { name: /^Quantity/ }), '400');
      await userEvent.type(screen.getByRole('textbox', { name: /^Deadline date/ }), '2026-11-27');
      await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
      expect(await screen.findByRole('group', { name: /needs a change/ })).toBeTruthy();
      expect(screen.getAllByText(message).length).toBeGreaterThan(0);
      expect(entered.get().productionOrders).toEqual([]);
    },
  );

  it('keeps an older order readable without assigning the current routing to it', async () => {
    const entered = createEnteredOrdersStore({
      customerOrders: [],
      productionOrders: [
        {
          plant,
          number: 'N-1007',
          article: 'Gear blank 32',
          quantity: 400,
          deadlineDate: '2026-11-27',
          priority: null,
          color: 'palette-1',
          suppliedLines: [],
          createdAtMs: g1Week.fromMs,
          createdBy: 'planner',
        },
      ],
    });
    renderPlanningAt(
      planningLinks.orders.order({ plant, orderId: 'po-N-1007' }).href,
      undefined,
      undefined,
      undefined,
      entered,
    );
    await screen.findByRole('heading', { name: 'Order N-1007' });
    expect(screen.getByText(/Gear blank 32, 400 pcs, deadline/)).toBeTruthy();
    expect(screen.getByText(/Recover the original routing/)).toBeTruthy();
    expect(screen.queryByText(/all placed/)).toBeNull();
    expect(screen.queryByText('N-1007.10')).toBeNull();
  });

  it.each(['order first', 'machine first'])(
    '%s: released work survives the removal of its source routing and rates',
    async (sequence) => {
      const entered = createEnteredOrdersStore();
      const before = sequence === 'order first' ? { ...g1, equipment: [] } : g1;
      const source = snapshotSource(async (range, options) =>
        g1Snapshot(before, range, g1Pages, options.rules, options.entered),
      );
      renderPlanningAt(
        planningLinks.orders.new({ plant }).href,
        source,
        undefined,
        undefined,
        entered,
      );
      await userEvent.selectOptions(
        await screen.findByRole('combobox', { name: 'Article' }),
        'Gear blank 32',
      );
      await userEvent.type(screen.getByRole('textbox', { name: /^Quantity/ }), '400');
      await userEvent.type(screen.getByRole('textbox', { name: /^Deadline date/ }), '2026-11-27');
      await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
      await screen.findByRole('heading', { name: 'Order N-1007' });
      if (sequence === 'order first')
        expect(screen.getAllByText(/No allowed machine is plannable/)).toHaveLength(2);
      cleanup();

      const load = (fixture: typeof g1, pages: typeof g1Pages) =>
        g1Snapshot(
          fixture,
          g1Week,
          pages,
          effectivePlanningRules({ company: {}, plants: {} }, plant),
          entered.get(),
        );
      const released = load(before, g1Pages).productionOrders.find((o) => o.number === 'N-1007');
      expect(released?.jobOrders).toHaveLength(2);
      expect(released?.jobOrders[0]?.plannedRunS).toBeGreaterThan(0);
      const withMachines = load(g1, g1Pages).productionOrders.find((o) => o.number === 'N-1007');
      expect(withMachines).toEqual(released);
      const after = load({ ...g1, productionOrders: [] }, { ...g1Pages, routings: [] });
      expect(after.productionOrders.find((o) => o.number === 'N-1007')).toEqual(released);
      const order = planningLinks.orders.order({ plant, orderId: 'po-N-1007' });
      renderPlanningAt(order.href, sourceOf(after));
      await screen.findByRole('heading', { name: 'Order N-1007' });
      expect(screen.queryByText(/No allowed machine is plannable/)).toBeNull();
      await userEvent.click(screen.getByRole('link', { name: 'Edit' }));
      expect(
        ((await screen.findByRole('combobox', { name: 'Article' })) as HTMLSelectElement).value,
      ).toBe('Gear blank 32');
      cleanup();
      renderGanttRoute({ zoom: 'week', from: '2026-11-23' }, sourceOf(after));
      const row = within(await findGantt()).getByRole('row', { name: /^Not placed/ });
      expect(row.textContent).toContain('N-1007.10');
      expect(row.textContent).toContain('N-1007.20');
    },
  );
});
