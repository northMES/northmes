// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { type MaterialStock, projectMaterial } from '../src/index.ts';

const article = { articleId: 'bar', warehouseId: 'A' };
const consumption = {
  ...article,
  id: 'T',
  kind: 'consumption',
  quantity: '-8',
  erpMs: 90,
  productionOrderId: 'parent',
  operationIds: ['20'],
} as const;
const output = {
  ...article,
  id: 'R',
  kind: 'output',
  quantity: '10',
  erpMs: 95,
  productionOrderId: 'child',
} as const;
const stock = {
  warehouseIds: ['A'],
  balances: [{ ...article, quantity: '5' }],
  movements: [consumption, output],
};
function job(id: string, operationId: string, setupStartMs: number, endMs: number) {
  return { id, operationId, placement: { setupStartMs, runStartMs: setupStartMs + 2, endMs } };
}
const parent = {
  id: 'parent',
  operations: [{ id: '20', sequence: 20 }],
  jobOrders: [job('p', '20', 30, 40)],
};
const child = {
  id: 'child',
  operations: [{ id: '10', sequence: 10 }],
  jobOrders: [job('c', '10', 10, 25)],
};

it('MW1 rejects repeated movement IDs, including identical rows and ties between different consumers', () => {
  const other = { ...consumption, productionOrderId: 'other' };
  const orders = [parent, { ...parent, id: 'other', jobOrders: [job('q', '20', 30, 40)] }];
  for (const movements of [
    [consumption, consumption],
    [other, consumption],
    [consumption, other],
  ]) {
    expect(() => projectMaterial(orders, { ...stock, movements }, 0)).toThrow(
      'Duplicate movement id',
    );
  }
});

it('MW1 rejects reversed and zero quantities for each movement kind', () => {
  const reversed: MaterialStock['movements'] = [
    { ...consumption, quantity: '0.000001' },
    { ...output, quantity: '-1' },
    { ...article, id: 'I', kind: 'purchase', erpMs: 1, quantity: '-1' },
    { ...article, id: 'N', kind: 'transferIn', erpMs: 1, quantity: '-1' },
    { ...article, id: 'M', kind: 'transferOut', erpMs: 1, quantity: '1' },
    { ...article, id: 'O', kind: 'customerDemand', erpMs: 1, quantity: '1' },
  ];
  for (const movement of reversed) {
    for (const quantity of [movement.quantity, '0.000000']) {
      const input = { ...stock, movements: [{ ...movement, quantity }] };
      expect(() => projectMaterial([parent, child], input, 0)).toThrow('Invalid movement sign');
    }
  }
});

it('MW1 keeps identically numbered operations on different orders separate across repeated lines', () => {
  const other = { ...parent, id: 'other', jobOrders: [job('q', '20', 10, 20)] };
  const movements = [
    { ...consumption, id: 'B', productionOrderId: 'other', quantity: '-4' },
    { ...consumption, id: 'A', productionOrderId: 'other', quantity: '-1' },
    consumption,
  ];
  for (const orders of [
    [parent, other],
    [other, parent],
  ]) {
    const result = projectMaterial(orders, { ...stock, movements }, 0);
    expect(result.steps.map((step) => [step.atMs, step.movementId, step.balance])).toEqual([
      [10, 'A', '4.000000'],
      [10, 'B', '0.000000'],
      [30, 'T', '-8.000000'],
    ]);
    expect(result.warnings.map((w) => w.jobOrderId)).toEqual(['p']);
  }
});

it('MW1 moving setup ahead of child output warns the parent without changing the saved plan', () => {
  const draft = { ...parent, jobOrders: [job('p', '20', 24, 34)] };
  expect(projectMaterial([draft, child], stock, 0).warnings).toEqual([
    { jobOrderId: 'p', movementId: 'T', articleId: 'bar', atMs: 24, balance: '-3.000000' },
  ]);
  expect(projectMaterial([parent, child], stock, 0).warnings).toEqual([]);
});

it('MW1 charges a confirmed line once at the earlier consuming operation and warns both splits before final output', () => {
  const consuming = {
    ...parent,
    operations: [{ id: '30', sequence: 30 }, ...parent.operations],
    jobOrders: [job('other', '30', 50, 60), job('b', '20', 30, 35), job('a', '20', 40, 45)],
  };
  const supplying = {
    ...child,
    operations: [{ id: 'last', sequence: 20 }, ...child.operations],
    jobOrders: [job('c', '10', 5, 65), job('d', 'last', 10, 25), job('e', 'last', 20, 31)],
  };
  const result = projectMaterial(
    [supplying, consuming],
    {
      ...stock,
      movements: [output, { ...consumption, operationIds: ['30', '20'] }],
    },
    0,
  );
  expect(result.steps).toEqual([
    { movementId: 'T', articleId: 'bar', atMs: 30, balance: '-3.000000' },
    { movementId: 'R', articleId: 'bar', atMs: 31, balance: '7.000000' },
  ]);
  expect(result.warnings.map((w) => w.jobOrderId)).toEqual(['a', 'b']);
});

it('MW1 counts only the confirmed remaining consumption of a started job, at now', () => {
  const started = {
    ...parent,
    jobOrders: [{ ...job('p', '20', 30, 40), status: 'started', quantity: 100 }],
  };
  const result = projectMaterial([started], { ...stock, movements: [consumption] }, 35);
  expect(result.steps).toEqual([
    { movementId: 'T', articleId: 'bar', atMs: 35, balance: '-3.000000' },
  ]);
  expect(result.warnings.map((w) => w.jobOrderId)).toEqual(['p']);
});

it('MW1 uses ERP dates for incomplete splits and missing orders, keeping unplaced jobs in the warning', () => {
  const incomplete = {
    ...parent,
    jobOrders: [...parent.jobOrders, { id: 'q', operationId: '20' }],
  };
  const result = projectMaterial([incomplete], stock, 0);
  expect(result.steps.map((step) => step.atMs)).toEqual([90, 95]);
  expect(result.warnings.map((w) => w.jobOrderId)).toEqual(['p', 'q']);
});

it('MW1 pools mapped warehouses per article and detects a one-millionth shortage at full precision', () => {
  const result = projectMaterial(
    [parent],
    {
      warehouseIds: ['A', 'B'],
      balances: [
        { ...article, quantity: '999999999999.999999' },
        { ...article, warehouseId: 'B', quantity: '-0.000001' },
        { ...article, warehouseId: 'C', quantity: '50' },
        { ...article, articleId: 'coil', quantity: '30' },
      ],
      movements: [
        { ...output, warehouseId: 'C', erpMs: 10 },
        { ...consumption, quantity: '-999999999999.999998' },
        { ...consumption, id: 'T2', quantity: '-0.000001' },
      ],
    },
    0,
  );
  expect(result.steps.map((step) => step.balance)).toEqual(['0.000000', '-0.000001']);
  expect(result.warnings.map((w) => w.movementId)).toEqual(['T2']);
});

it('MW1 orders overdue movements at now, incoming before outgoing then by code units, regardless of input order', () => {
  const movements: MaterialStock['movements'] = [
    { ...consumption, id: 'a' },
    { ...article, id: 'Z', kind: 'customerDemand', quantity: '-2', erpMs: 10 },
    { ...article, id: 'z', kind: 'purchase', quantity: '5', erpMs: 45 },
    { ...article, id: 'y', kind: 'transferIn', quantity: '2', erpMs: 40 },
    { ...article, id: 'b', kind: 'transferOut', quantity: '-2', erpMs: 20 },
  ];
  for (const rows of [movements, [...movements].reverse()]) {
    const result = projectMaterial([parent], { ...stock, movements: rows }, 50);
    expect(result.steps.map((step) => [step.atMs, step.movementId, step.balance])).toEqual([
      [50, 'y', '7.000000'],
      [50, 'z', '12.000000'],
      [50, 'Z', '10.000000'],
      [50, 'a', '2.000000'],
      [50, 'b', '0.000000'],
    ]);
    expect(result.warnings).toEqual([]);
  }
});
