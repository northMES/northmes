// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { createG1BoardFieldsStore } from '../../../src/modules/planning/board-fields-store.ts';
import { g1Snapshot } from '../../../src/modules/planning/gantt-data-g1.ts';
import { labelStarts } from '../../../src/modules/planning/screens/board/board-cells.ts';
import { plant, renderGanttRoute, sourceOf } from './gantt-fixtures.tsx';

afterEach(cleanup);

it.each([
  { text: 'Bracket', locale: 'en', expected: 'en' },
  { text: 'Fäste', locale: undefined, expected: 'sv' },
])(
  'ADR0053 keeps $expected in the job label without changing the article code',
  async ({ text, locale, expected }) => {
    const snapshot = g1Snapshot();
    const source = sourceOf({
      ...snapshot,
      productionOrders: snapshot.productionOrders.map((order) => ({
        ...order,
        article: 'AX-1',
        articleName: { text, locale },
      })),
    });
    renderGanttRoute(
      { zoom: 'day', from: '2026-11-03' },
      source,
      'board',
      undefined,
      undefined,
      undefined,
      'sv',
    );
    const cell = await screen.findByRole('gridcell', { name: /1001\.10 AX-1/ });
    const label = document.getElementById(
      cell.getAttribute('aria-labelledby')?.split(' ')[1] ?? '',
    );
    expect(label?.querySelector(`[lang="${expected}"]`)?.textContent).toBe(text);
    expect(label?.textContent).toBe(`AX-1 ${text},`);
  },
);

it('keeps narrow labels past every overlapping earlier cell, even when jobs nest', () => {
  expect(
    labelStarts([
      { left: 0, width: 200 },
      { left: 20, width: 30 },
      { left: 60, width: 30 },
      { left: 300, width: 30 },
    ]),
  ).toEqual([206, 206, 206, 336]);
});

it('BO12 #893 keeps the configured fields beside the job number and shows setup', async () => {
  const store = createG1BoardFieldsStore();
  store.save(plant, { block: ['article', 'quantity', 'slot:connector.erpChange'] });
  renderGanttRoute({ zoom: 'day', from: '2026-11-03' }, undefined, 'board', store);
  const job = await screen.findByRole('gridcell', { name: /1001\.10 Bracket L/ });
  const article = job.getAttribute('aria-labelledby')?.split(' ')[1];
  expect(document.getElementById(article ?? '')?.textContent).toBe('Bracket L,');
  expect(job.textContent?.match(/Bracket L/g)).toHaveLength(1);
  expect(job.querySelector('[data-block-trailing]')?.textContent).toBe('ERP change');
  expect(
    screen.getByRole('gridcell', {
      name: /1001\.10 .*pending ERP change, quantity 600 to 640 pcs/,
    }),
  ).toBe(job);
  const setup = job.querySelector<HTMLElement>('[data-setup]');
  expect(setup?.style.width).toBe('24px');
});

it('BO12 #893 labels a narrow job in free space but leaves a tight gap clear', async () => {
  renderGanttRoute({ zoom: '4weeks', from: '2026-11-02' }, undefined, 'board');
  const last = await screen.findByRole('gridcell', { name: /1002\.10 Housing P/ });
  const label = document.querySelector<HTMLElement>('[data-outside-label="jo-1002-10"]');
  expect(label?.textContent).toContain('1002.10 Housing P');
  expect(Number.parseFloat(label?.style.left ?? '0')).toBeGreaterThan(
    Number.parseFloat(last.style.left) + Number.parseFloat(last.style.width),
  );
  expect(screen.getByRole('gridcell', { name: /1001\.10 Bracket L/ })).toBeTruthy();
  expect(document.querySelector('[data-outside-label="jo-1001-10"]')).toBeNull();
});
