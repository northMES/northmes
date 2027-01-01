// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import { Temporal } from 'temporal-polyfill';
import { describe, expect, it, vi } from 'vitest';
import {
  type BoardFieldRow,
  blockLines,
  boardFieldCatalog,
  boardQuantity,
  effectiveBoardFields,
  shownFields,
} from '../../../src/modules/planning/board-fields.ts';
import type { GanttSnapshot } from '../../../src/modules/planning/gantt-data.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';

const snapshot: GanttSnapshot = g1Snapshot();

/** The row of a job order of G1, by its id, as the board and the Gantt hand it over. */
function rowOf(id: string): BoardFieldRow {
  for (const order of snapshot.productionOrders) {
    const jobOrder = order.jobOrders.find((each) => each.id === id);
    const operation = order.operations.find((each) => each.id === jobOrder?.operationId);
    if (jobOrder !== undefined && operation !== undefined) {
      return { order, operation, jobOrder, analysis: snapshot.analysis.jobOrders[id] };
    }
  }
  throw new Error(`No job order ${id}`);
}

const machineName = (code: string | undefined) =>
  snapshot.equipment.find((each) => each.code === code)?.name ?? '';

const company = { block: ['article', 'quantity', 'end'], hover: ['operation', 'article'] };

describe('the board fields a plant shows (plan 07, Board settings; #762)', () => {
  it.each([
    ['0.000001', '0,000001 pcs'],
    ['1200.000000', '1\u00a0200 pcs'],
    ['12.500000', '12,5 pcs'],
  ])('shows %s with plant separators and no trailing zeros', (quantityText, expected) => {
    const { jobOrder } = rowOf('jo-1001-10');
    expect(boardQuantity({ ...jobOrder, quantityText }, DEFAULT_PRESENTATION)).toBe(expected);
  });

  it('uses the plan clock for both repeated hours and keeps the saved six-place quantity', () => {
    using browser = vi.spyOn(Temporal.Now, 'timeZoneId').mockReturnValue('Europe/Stockholm');
    const row = rowOf('jo-1001-10');
    const placement = {
      segments: [],
      setupStartMs: Date.parse('2026-10-25T00:30Z'),
      runStartMs: Date.parse('2026-10-25T01:30Z'),
      endMs: Date.parse('2026-10-25T13:05Z'),
    };
    const fields = shownFields(
      ['setupStart', 'runStart', 'quantity', 'end', 'orderDeadline'],
      { ...row, jobOrder: { ...row.jobOrder, placement, quantityText: '123456789012.123456' } },
      snapshot,
      machineName,
      { dateFormat: 'dmyDot', hourCycle: 'h12', numberFormat: 'commaPoint' },
    );
    expect(fields.map((field) => field.text)).toEqual([
      'from 25.10.2026 2:30 am CEST',
      'run from 25.10.2026 2:30 am CET',
      '123,456,789,012.123456 pcs',
      'ends 25.10.2026 2:05 pm',
      'due 06.11.2026 3:00 pm',
    ]);
    expect(fields[1]?.accessibleText).toBe('run start 25.10.2026 2:30 am CET');
    browser.mockReturnValue('UTC');
    const [deadline] = shownFields(['orderDeadline'], row, snapshot, machineName);
    expect(deadline?.accessibleText).toBe('order deadline 2026-11-06 15:00 CET');
  });

  it('#762 a plant without its own lists uses the company value of both', () => {
    expect(effectiveBoardFields({ company, plants: {} }, 'plant-a')).toEqual(company);
  });

  it('#762 a plant that sets one list keeps the company value of the other', () => {
    const settings = { company, plants: { 'plant-a': { hover: ['status'] } } };
    expect(effectiveBoardFields(settings, 'plant-a')).toEqual({
      block: company.block,
      hover: ['status'],
    });
    expect(effectiveBoardFields(settings, 'plant-b')).toEqual(company);
  });

  it('#762 lists the ERP keys found in the orders with a sample value and how many orders carry each', () => {
    const { erp } = boardFieldCatalog(snapshot);
    const drawing = erp.find((field) => field.id === 'erp:DRAWING_REV');
    expect(drawing).toMatchObject({
      label: 'DRAWING_REV',
      source: 'erp',
      sourceLabel: 'ERP field',
    });
    expect(drawing?.description).toBe('C, in 5 of 6 orders');
    expect(erp.find((field) => field.id === 'erp:HEAT_TREAT')?.description).toBe(
      'Hardened, in 1 of 6 orders',
    );
  });

  it('#762 lists the module fields with the module that contributes each', () => {
    const { module } = boardFieldCatalog(snapshot);
    expect(module.map((field) => [field.id, field.sourceLabel])).toEqual([
      ['slot:connector.erpChange', 'ERP connector'],
      ['slot:tooling.toolLife', 'Acme tooling'],
    ]);
  });

  it('#762 shows the values of NorthMES, ERP and module fields in the order asked, and skips a field without a value', () => {
    const fields = shownFields(
      ['operation', 'erp:SURFACE', 'customer', 'slot:connector.erpChange', 'erp:HEAT_TREAT'],
      rowOf('jo-1001-10'),
      snapshot,
      machineName,
    );
    expect(fields.map((field) => [field.label, field.value])).toEqual([
      ['Operation', '10, Turn'],
      ['SURFACE', 'Zinc plated'],
      ['Customer', 'Hallberg Verkstad AB, Svea Komponent AB'],
      ['ERP change', 'Quantity 600 to 640 pcs, waiting'],
    ]);
  });

  it('#762 puts the first block field beside the job number, the others after it and module fields at the trailing edge', () => {
    const lines = blockLines(
      ['article', 'quantity', 'end', 'slot:connector.erpChange'],
      rowOf('jo-1001-10'),
      snapshot,
      machineName,
    );
    expect(lines.first).toBe('Bracket L');
    expect(lines.second).toMatch(/^600 pcs, ends 2026-11-04 08:00( CET)?$/);
    expect(lines.trailing.map((field) => field.text)).toEqual(['ERP change']);
    expect(lines.extraNames).toEqual(['pending ERP change, quantity 600 to 640 pcs']);
  });

  it('names configured operation, durations and status only where the cell lacks them', () => {
    const fields = ['operation', 'setupAndRun', 'status', 'quantity'];
    const job = rowOf('jo-1001-10');
    expect(blockLines(fields, job, snapshot, machineName, 'board').extraNames).toEqual([
      'operation 10, Turn',
      expect.stringMatching(/^setup and run .+, .+/),
      'status Planned',
    ]);
    expect(blockLines(fields, job, snapshot, machineName).extraNames).toEqual([]);
  });

  it('#762 names an ERP field on a block by its key, as the article and quantity need no extra words', () => {
    const lines = blockLines(
      ['erp:DRAWING_REV', 'quantity'],
      rowOf('jo-1001-10'),
      snapshot,
      machineName,
    );
    expect(lines.first).toBe('C');
    expect(lines.extraNames).toEqual(['DRAWING_REV C']);
  });

  it('#762 Setup and run keeps the retool a run saves, as the Gantt card says it', () => {
    const withRun = {
      ...snapshot,
      runs: [{ savedSetups: [{ jobOrderId: 'jo-1001-10', setupS: 1800 }] }],
    } as unknown as GanttSnapshot;
    const [field] = shownFields(['setupAndRun'], rowOf('jo-1001-10'), withRun, machineName);
    expect(field?.value).toBe('30 min, retool saved by the run (30 min), 5 h');
  });

  it('#762 Late by adds no words to the name of a block of an order on time', () => {
    const lines = blockLines(['article', 'lateBy'], rowOf('jo-1001-10'), snapshot, machineName);
    expect(lines.second).toBe('Not late');
    expect(lines.extraNames).toEqual([]);
  });
});
