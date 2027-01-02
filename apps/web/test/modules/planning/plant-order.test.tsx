// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import {
  boardSearch,
  ganttSearch,
  startOfFrom,
} from '../../../src/modules/planning/gantt-search.ts';
import { shellModules } from '../../../src/modules.ts';
import { resetAnnouncements } from '../../../src/ui/lib/announce.ts';
import { companies, fakeApi, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);
const paper = crypto.randomUUID();
const stores = crypto.randomUUID();
const replacement = crypto.randomUUID();
const lineId = crypto.randomUUID();
const customerOrderId = crypto.randomUUID();
const href = planningLinks.orders.order(
  { plant: 'plant-a', orderId: crypto.randomUUID() },
  { source: 'plant' },
).href;
function open(
  path: string,
  errorCode?: string,
  delayS: number | null = null,
  permissions: string[] = ['planning.productionOrder:read'],
  writes?: unknown[],
  paged = false,
  saveMaterial?: () => Promise<Response>,
  numberFormat?: () => string,
  {
    timeZone,
    storedUnit = 'PIECE',
    firstSetupStartAt = '2027-01-03T23:30:00Z',
  }: {
    timeZone?: string;
    storedUnit?: 'PIECE' | null;
    firstSetupStartAt?: string;
  } = {},
) {
  const api = fakeApi({
    CoreCompanies: () => ({
      coreCompanies: companies().coreCompanies.map((company) => ({
        ...company,
        dataLanguage: 'sv',
      })),
    }),
    CoreViewer: () => viewer(['planning.productionOrder:read'], []),
  });
  return renderShellAt(path, shellModules, {
    fetch: async (url, init) => {
      if ((numberFormat || timeZone) && String(url).includes('/web/modules?')) {
        const data = await (await api.fetch(url, init)).json();
        if (timeZone) data.plant.timeZone = timeZone;
        if (numberFormat) data.plant.presentation.numberFormat = numberFormat();
        data.plant.presentation.dateFormat = 'dmyDot';
        data.plant.presentation.hourCycle = 'h12';
        return Response.json(data);
      }
      if (!init?.body) return api.fetch(url, init);
      const { operationName, variables } = JSON.parse(String(init?.body));
      if (operationName === 'SuppliedLines') {
        const later = variables.after === 'demand-end';
        return Response.json({
          data: {
            planningProductionOrderDemands: {
              edges: href.includes(variables.productionOrderId)
                ? [
                    {
                      node: {
                        id: lineId,
                        customerOrderId,
                        customerOrderNumber: 'CO-702',
                        ...(variables.showCustomer && {
                          customer: { id: 'buyer', code: 'V1', name: 'Valve works' },
                        }),
                        lineNumber: later ? 20 : 10,
                        quantity: '123.000001',
                      },
                    },
                  ]
                : [],
              pageInfo: { endCursor: 'demand-end', hasNextPage: !later },
            },
          },
        });
      }
      if (operationName === 'PlanningOrderLinks') {
        const second = variables.after === 'cursor-links';
        const number = variables.parents
          ? variables.search === 'X'
            ? 'X1'
            : 'NEW'
          : second
            ? 'NEXT'
            : 'LEAF';
        const id =
          number === 'NEW'
            ? second
              ? '019a0000-0000-7000-8000-000000000002'
              : '019a0000-0000-7000-8000-000000000001'
            : number === 'LEAF'
              ? 'child'
              : number;
        return new Response(
          JSON.stringify({
            data: {
              planningOrderLinks: {
                edges: [{ node: { id, number } }],
                pageInfo: { endCursor: 'cursor-links', hasNextPage: !second },
              },
            },
          }),
          { headers: { 'content-type': 'application/graphql-response+json' } },
        );
      }
      if (operationName === 'MaterialChoices') {
        function page(
          search: string,
          after: string | null,
          cursor: string,
          id: string,
          code: string,
        ) {
          if (after === cursor)
            return {
              edges: [{ node: { id, code, name: 'Later', stockUnit: 'METRE' } }],
              pageInfo: { hasNextPage: false, endCursor: 'last' },
            };
          if (search) return { edges: [], pageInfo: { hasNextPage: false, endCursor: null } };
          return {
            edges: [{ node: { id: replacement, code: 'BOX', name: 'Box', stockUnit: 'KILOGRAM' } }],
            pageInfo: { hasNextPage: true, endCursor: cursor },
          };
        }
        return Response.json({
          data: {
            coreArticles: page(
              variables.article,
              variables.articleAfter,
              'articles',
              paper,
              'PAPER',
            ),
            coreWarehouses: page(
              variables.warehouse,
              variables.warehouseAfter,
              'warehouses',
              stores,
              'STORES',
            ),
          },
        });
      }
      if (operationName === 'ChangeOrderMaterial') {
        writes?.push(variables.input);
        if (saveMaterial) return saveMaterial();
        return Response.json({ data: { planningChangeOrderMaterial: { id: 'step', version: 3 } } });
      }
      if (operationName === 'OrderMaterialLines') {
        if (!paged) return new Response('Unexpected standalone request', { status: 500 });
        const later = variables.after === 'line-end';
        const node = {
          id: later ? 'later-line' : lineId,
          articleId: paper,
          articleCode: later ? 'ROLL' : 'PAPER',
          sourceWarehouseId: stores,
          warehouseCode: 'STORES',
          quantity: '2.000001',
          stockUnit: 'PIECE',
          note: 'Keep dry\nStack flat',
        };
        return Response.json({
          data: {
            planningOrderMaterialLines: {
              edges: variables.operationId === 'step' ? [{ node }] : [],
              pageInfo: {
                endCursor: 'line-end',
                startCursor: 'line-start',
                hasNextPage: !later,
                hasPreviousPage: later,
              },
            },
          },
        });
      }
      if (operationName === 'OrderMaterials' && writes?.length && !paged)
        return new Response('Unavailable', { status: 500 });
      if (operationName === 'OrderMaterials')
        return new Response(
          JSON.stringify({
            data: {
              planningOrderMaterials: {
                pageInfo: {
                  endCursor: 'materials-end',
                  startCursor: 'materials-start',
                  hasNextPage: paged && !variables.after,
                  hasPreviousPage: !!variables.after,
                },
                edges: (variables.after === 'materials-end'
                  ? [
                      {
                        id: 'later',
                        version: 4,
                        displayNumber: 'LIVE.1010',
                        editable: true,
                        hasMaterials: false,
                        lines: [],
                      },
                    ]
                  : [
                      {
                        id: 'step',
                        version: 2,
                        displayNumber: 'LIVE.10',
                        editable: true,
                        hasMaterials: true,
                        lines: paged
                          ? null
                          : [
                              {
                                id: lineId,
                                articleId: paper,
                                articleCode: 'PAPER',
                                sourceWarehouseId: stores,
                                warehouseCode: 'STORES',
                                quantity: '123456789012.000001',
                                stockUnit: storedUnit,
                                note: 'Keep dry\nStack flat',
                              },
                            ],
                      },
                      {
                        id: 'started',
                        version: 2,
                        displayNumber: 'LIVE.20',
                        editable: false,
                        hasMaterials: false,
                        lines: [],
                      },
                    ]
                ).map((node) => ({ node })),
              },
            },
          }),
          { headers: { 'content-type': 'application/graphql-response+json' } },
        );
      if (operationName !== 'PlantOrderDetails') return api.fetch(url, init);
      const second = variables.after === 'cursor-one';
      const data = {
        coreViewer: { plantPermissions: permissions },
        planningGanttRows: {
          edges: [{ node: { id: variables.id, firstSetupStartAt } }],
        },
        planningProductionOrder: {
          version: 3,
          parentOrder: { id: 'parent', number: 'ROOT' },
          id: variables.id,
          number: 'LIVE',
          stockUnit: 'METRE',
          lateFacts: { delayS },
          quantity: '1234.500001',
          article:
            !errorCode && permissions.includes('core.article:read')
              ? { id: 'rail', name: 'Styrskena', code: 'GR-800-R02' }
              : null,
          status: 'released',
          deadlineDate: '2027-01-15',
          deadlineTime: '14:05',
          priority: null,
          routingSnapshotStatus: 'recorded',
        },
        planningDeadlineRule: { value: 'startOfDay', source: 'default' },
        planningJobOrders: {
          edges: [
            {
              node: {
                id: 'job',
                displayNumber: second ? 'LIVE.26' : 'LIVE.1',
                name: 'Saw',
                quantity: '1234.500001',
                operationStatus: 'registered',
                operation: { isLocked: second },
                status: 'planned',
                equipmentId: null,
                cycleTimeEntry: { value: 1.5, unit: 'SECOND' },
              },
            },
          ],
          pageInfo: {
            endCursor: 'cursor-one',
            startCursor: 'cursor-two',
            hasNextPage: !second,
            hasPreviousPage: second,
          },
        },
      };
      const errors = errorCode
        ? [
            {
              path: ['planningProductionOrder', 'article'],
              message: 'Article unavailable',
              extensions: { errorCode },
            },
          ]
        : undefined;
      return new Response(JSON.stringify({ data, errors }), {
        headers: { 'content-type': 'application/graphql-response+json' },
      });
    },
  });
}
it('PO1 hides live timelines from an order reader without calendar access', async () => {
  open(href, undefined, null, [
    'planning.productionOrder:read',
    'core.equipment:read',
    'core.equipmentGroup:read',
  ]);
  await screen.findByRole('heading', { name: 'Order LIVE' });
  expect(screen.queryByRole('link', { name: 'Show on board' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Open on Gantt' })).toBeNull();
});
it.each([
  ['2027-01-03T23:30:00Z', '2027-01-04T00:30', '2027-01-03T23:30:00Z'],
  ['2026-10-25T00:30:00Z', '2026-10-25T02:30', '2026-10-25T00:30:00Z'],
  ['2026-10-25T01:30:00Z', '2026-10-25T02:30', '2026-10-25T00:30:00Z'],
] as const)(
  'PO1 opens both live timelines for setup %s',
  async (firstSetupStartAt, from, start) => {
    const timeZone = 'Europe/Stockholm';
    open(
      href,
      undefined,
      null,
      [
        'planning.productionOrder:read',
        'core.calendar:read',
        'core.equipment:read',
        'core.equipmentGroup:read',
      ],
      undefined,
      false,
      undefined,
      undefined,
      {
        timeZone,
        firstSetupStartAt,
      },
    );
    const order = href.split('?')[0]?.split('/').at(-1);
    for (const [name, path, parse] of [
      ['Show on board', 'board', boardSearch],
      ['Open on Gantt', 'order-gantt', ganttSearch],
    ] as const) {
      const link = await screen.findByRole('link', { name });
      const url = new URL(link.getAttribute('href') ?? '', 'https://example.test');
      expect(url.pathname).toBe(`/plant-a/planning/${path}`);
      const search = parse(Object.fromEntries(url.searchParams));
      expect(search).toEqual({
        source: 'plant',
        order,
        from,
        ...(path === 'order-gantt' && { q: 'LIVE' }),
      });
      expect(startOfFrom(search.from ?? '', 'week', timeZone, '06:00')).toBe(Date.parse(start));
    }
  },
);
it('#78 identifies the waiting customer when the planner can read customers', async () => {
  open(href, undefined, null, [
    'planning.productionOrder:read',
    'planning.customerOrder:read',
    'core.customer:read',
  ]);
  const link = await screen.findByRole('link', { name: 'CO-702, line 10' });
  expect(link.closest('li')?.textContent).toContain('Valve works (V1)');
});
it('#78 follows a supplied customer line from the production order and pages exact quantities', async () => {
  open(
    href,
    undefined,
    null,
    ['planning.productionOrder:read', 'planning.customerOrder:read'],
    undefined,
    false,
    undefined,
    () => 'pointComma',
  );
  const link = await screen.findByRole('link', { name: 'CO-702, line 10' });
  expect(link.getAttribute('href')).toBe(
    planningLinks.customerOrders.customerOrder(
      { plant: 'plant-a', customerOrderId },
      { source: 'plant' },
    ).href,
  );
  screen.getByText('123,000001 m');
  expect(screen.queryByText(/Valve works/)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Next supplied lines' }));
  await screen.findByRole('link', { name: 'CO-702, line 20' });
  await screen.findByText('Supplied lines, page 2', { selector: '#announcer-polite' });
  expect(screen.queryByText('CO-702, line 10')).toBeNull();
});
it('E02-S05 order details read the article name and full variant code in release list order', async () => {
  open(href, undefined, null, ['planning.productionOrder:read', 'core.article:read']);
  await screen.findByText('LIVE.1');
  expect(screen.queryByRole('link', { name: 'Edit order' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Supplied customer lines' })).toBeNull();
  expect(screen.getByText('Article').nextElementSibling?.textContent).toBe('Styrskena GR-800-R02');
  expect(screen.getByText('Styrskena').lang).toBe('sv');
  expect(screen.getByText('GR-800-R02').closest('[lang="sv"]')).toBeNull();
  const region = screen.getByRole('region', { name: 'Released jobs, scrolls sideways' });
  expect(region.tabIndex).toBe(0);
  expect(region.contains(screen.getByRole('table', { name: 'Released jobs' }))).toBe(true);
});

it('#75 shows order and released job values in the plant format', async () => {
  open(href, undefined, null, undefined, undefined, false, undefined, () => 'pointComma');
  await screen.findByText('LIVE.1');
  expect(screen.getAllByText('1.234,500001 m')).toHaveLength(2);
  screen.getByText('15.01.2027 2:05 pm');
  screen.getByText('1,5 s');
});

it('DR7 a reader can follow parent and child links but cannot change them', async () => {
  open(href);
  for (const [number, orderId] of [
    ['ROOT', 'parent'],
    ['LEAF', 'child'],
  ] as const) {
    const link = await screen.findByRole('link', { name: `${number} (${orderId})` });
    expect(link.getAttribute('href')).toBe(
      planningLinks.orders.order({ plant: 'plant-a', orderId }, { source: 'plant' }).href,
    );
  }
  expect(screen.queryByRole('combobox', { name: 'Parent order' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Unlink parent' })).toBeNull();
});
it('DR7 distinguishes identical parent numbers on separate pages and keeps the label on return', async () => {
  open(href, undefined, null, ['planning.productionOrder:read', 'planning.productionOrder:update']);
  const user = userEvent.setup();
  const first = 'NEW (019a0000-0000-7000-8000-000000000001)';
  const second = 'NEW (019a0000-0000-7000-8000-000000000002)';
  await screen.findByRole('option', { name: first });
  await user.click(screen.getByRole('button', { name: 'Next parents' }));
  await screen.findByRole('option', { name: second });
  expect(screen.queryByRole('option', { name: first })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Previous parents' }));
  await screen.findByRole('option', { name: first });
});
it('DR7 pages children independently of jobs and searches new parents by number', async () => {
  open(href, undefined, null, ['planning.productionOrder:read', 'planning.productionOrder:update']);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Next children' }));
  await screen.findByRole('link', { name: 'NEXT (NEXT)' });
  await user.click(screen.getByRole('button', { name: 'Next jobs' }));
  await screen.findByText('LIVE.26');
  screen.getByRole('link', { name: 'NEXT (NEXT)' });
  await user.click(screen.getByRole('button', { name: 'Previous children' }));
  await screen.findByRole('link', { name: 'LEAF (child)' });
  await user.type(screen.getByRole('searchbox', { name: 'Search parent orders' }), 'X');
  await screen.findByRole('option', { name: 'X1 (X1)' });
  expect(screen.getByText('Search parent orders', { selector: 'label' })).toHaveProperty(
    'control',
    screen.getByRole('searchbox', { name: 'Search parent orders' }),
  );
  expect(screen.queryByRole('option', { name: /^NEW / })).toBeNull();
});
it('shows total material to readers and only allows changes before work starts', async () => {
  const permissions = ['planning.productionOrder:read', 'core.article:read', 'core.warehouse:read'];
  open(href, undefined, null, permissions);
  await screen.findByText(/PAPER.*123 456 789 012,000001.*STORES/);
  expect(screen.queryByRole('button', { name: /Add material/ })).toBeNull();
  cleanup();
  open(href, undefined, null, [...permissions, 'planning.productionOrder:update']);
  await screen.findByRole('button', { name: 'Add material to LIVE.10' });
  expect(screen.queryByRole('button', { name: 'Add material to LIVE.20' })).toBeNull();
});
async function editMaterial(saveMaterial?: () => Promise<Response>, numberFormat?: () => string) {
  const user = userEvent.setup();
  const writes: unknown[] = [];
  open(
    href,
    undefined,
    null,
    [
      'planning.productionOrder:read',
      'planning.productionOrder:update',
      'core.article:read',
      'core.warehouse:read',
    ],
    writes,
    false,
    saveMaterial,
    numberFormat,
  );
  await user.click(await screen.findByRole('button', { name: 'Edit PAPER on LIVE.10' }));
  await screen.findAllByRole('option', { name: 'BOX, Box' });
  return {
    user,
    writes,
    save: screen.getByRole('button', { name: 'Save material' }),
    quantity: screen.getByLabelText<HTMLInputElement>('Total quantity (pcs)'),
  };
}

it('E06-S07 allows only a note edit for an unknown material unit', async () => {
  const user = userEvent.setup();
  const writes: unknown[] = [];
  open(
    href,
    undefined,
    null,
    [
      'core.article:read',
      'core.warehouse:read',
      'planning.productionOrder:read',
      'planning.productionOrder:update',
    ],
    writes,
    false,
    undefined,
    undefined,
    { storedUnit: null },
  );
  await screen.findByText(/PAPER.*123 456 789 012,000001 \(unit unknown\) total from STORES/);
  await user.click(screen.getByRole('button', { name: 'Edit PAPER on LIVE.10' }));
  screen.getByText(/retire the material and add it again/i);
  expect(screen.queryByLabelText(/^Total quantity/)).toBeNull();
  expect(screen.queryByLabelText('Source warehouse')).toBeNull();
  expect(screen.queryByLabelText('Material article')).toBeNull();
  const note = screen.getByLabelText(/^Note/);
  await user.clear(note);
  await user.type(note, 'Keep flat');
  await user.click(screen.getByRole('button', { name: 'Save material' }));
  await screen.findByText(/Material saved.*could not refresh/i, { selector: 'p' });
  expect(writes).toMatchObject([
    {
      materialId: lineId,
      articleId: paper,
      sourceWarehouseId: stores,
      quantity: '123456789012.000001',
      note: 'Keep flat',
    },
  ]);
});
it('E06-S07 restores the stored unit when reselecting the original article after a unit change', async () => {
  const { user } = await editMaterial();
  const article = screen.getByLabelText('Material article');
  await user.selectOptions(article, replacement);
  screen.getByLabelText('Total quantity (kg)');
  await user.click(screen.getByRole('button', { name: 'Next articles' }));
  await screen.findByRole('option', { name: 'PAPER, Later' });
  await user.selectOptions(article, paper);
  screen.getByLabelText('Total quantity (pcs)');
});
it('#75 keeps the exact material total in the opening format across reconnect', async () => {
  let format = 'pointComma';
  const { user, quantity, save, writes } = await editMaterial(undefined, () => format);
  screen.getByText(/PAPER.*123\.456\.789\.012,000001 pcs total from STORES/);
  expect(quantity.value).toBe('123.456.789.012,000001');
  format = 'commaPoint';
  window.dispatchEvent(new Event('online'));
  await screen.findByText(/PAPER.*123,456,789,012\.000001 pcs total from STORES/);
  expect(quantity.value).toBe('123.456.789.012,000001');
  await user.click(save);
  await screen.findByText(/Material saved.*could not refresh/i, { selector: 'p' });
  expect(writes).toMatchObject([{ quantity: '123456789012.000001' }]);
});

it('#75 refuses misplaced groups and keeps the decimal comma of an in-progress edit', async () => {
  let format = 'pointComma';
  const { user, quantity, save, writes } = await editMaterial(undefined, () => format);
  await user.clear(quantity);
  await user.type(quantity, '12.34');
  await user.click(save);
  await screen.findByText('Enter a number like 1.234,5.', { selector: 'p' });
  expect(writes).toEqual([]);
  await user.clear(quantity);
  await user.type(quantity, '1,234');
  format = 'commaPoint';
  window.dispatchEvent(new Event('online'));
  await screen.findByText(/PAPER.*123,456,789,012\.000001 pcs total from STORES/);
  await user.click(save);
  await screen.findByText(/Material saved.*could not refresh/i, { selector: 'p' });
  expect(writes).toMatchObject([{ quantity: '1.234' }]);
});

it('#1196 shows a busy Save material until the request settles', async () => {
  const request = Promise.withResolvers<Response>();
  const { user, save } = await editMaterial(() => request.promise);
  await user.click(save);
  expect(save.getAttribute('aria-busy')).toBe('true');
  request.resolve(new Response('Unavailable', { status: 500 }));
  await screen.findByText(/Could not confirm the change/, { selector: 'p' });
  expect(save.hasAttribute('aria-busy')).toBe(false);
});

it('#1196 clears validation on correction and keeps an uncertain save warning through edits', async () => {
  const { user, quantity, save } = await editMaterial(async () => {
    throw new TypeError('Connection lost');
  });
  await user.clear(quantity);
  await user.type(quantity, '0');
  await user.click(save);
  screen.getByText(/Enter a positive total/, { selector: 'p' });
  await screen.findByText(/Enter a positive total/, { selector: '#announcer-assertive' });
  await user.clear(quantity);
  await user.type(quantity, '5');
  expect(screen.queryByText(/Enter a positive total/, { selector: 'p' })).toBeNull();
  await user.click(save);
  await screen.findByText(/Could not confirm the change/, { selector: 'p' });
  await user.clear(quantity);
  await user.type(quantity, '6');
  screen.getByText(/Could not confirm the change/, { selector: 'p' });
});

it.each([
  ['PRECONDITION', 'core.article_not_assigned', /Choose an active article/],
  ['BAD_USER_INPUT', undefined, /Choose an active warehouse/],
  ['PRECONDITION', 'planning.material_started', /Only unstarted operations/],
  ['PRECONDITION', 'planning.material_unit_changed', /Reload.*confirm the quantity.*stock unit/],
  ['CONFLICT', 'core.version_conflict', /operation changed.*Reload the order/],
  ['FORBIDDEN', 'core.forbidden', /permission to change materials/],
  ['INTERNAL_SERVER_ERROR', 'core.internal', /Could not confirm the change/],
] as const)(
  '#1196 gives safe material save advice for %s (%s)',
  async (code, errorCode, advice) => {
    const { user, save } = await editMaterial(async () =>
      Response.json({ errors: [{ message: 'Private detail', extensions: { code, errorCode } }] }),
    );
    await user.click(save);
    await screen.findByText(advice, { selector: 'p' });
    await screen.findByText(advice, { selector: '#announcer-assertive' });
    expect(screen.getByRole('dialog').querySelector('[role="alert"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Private detail');
  },
);

it('#1196 announces each material picker page through the shared queue', async () => {
  const { user } = await editMaterial();
  resetAnnouncements();
  await user.click(screen.getByRole('button', { name: 'Next articles' }));
  await screen.findByText('Articles, page 2', { selector: '#announcer-polite' });
  await user.click(screen.getByRole('button', { name: 'Next warehouses' }));
  await screen.findByText('Warehouses, page 2', { selector: '#announcer-polite' });
  expect(screen.getByRole('dialog').querySelector('[aria-live], [role="status"]')).toBeNull();
});

it('#1196 pages the lines of one operation without changing operations', async () => {
  const user = userEvent.setup();
  open(
    href,
    undefined,
    null,
    [
      'planning.productionOrder:read',
      'core.article:read',
      'core.warehouse:read',
      'planning.productionOrder:update',
    ],
    [],
    true,
  );
  await user.click(await screen.findByRole('button', { name: 'Show materials for LIVE.10' }));
  await screen.findByText(/PAPER.*2,000001 pcs total from STORES/);
  await user.click(screen.getByRole('button', { name: 'Next materials for LIVE.10' }));
  await screen.findByRole('button', { name: 'Edit ROLL on LIVE.10' });
  expect(screen.queryByText(/PAPER.*STORES/)).toBeNull();
  screen.getByRole('heading', { name: 'Operation LIVE.20' });
  await user.click(screen.getByRole('button', { name: 'Previous materials for LIVE.10' }));
  await screen.findByRole('button', { name: 'Edit PAPER on LIVE.10' });
});
it('pages material operations independently and keeps the edited page and focus after saving', async () => {
  const user = userEvent.setup();
  const writes: unknown[] = [];
  open(
    href,
    undefined,
    null,
    [
      'core.article:read',
      'core.warehouse:read',
      'planning.productionOrder:read',
      'planning.productionOrder:update',
    ],
    writes,
    true,
  );
  await user.click(await screen.findByRole('button', { name: 'Next children' }));
  await screen.findByRole('link', { name: 'NEXT (NEXT)' });
  resetAnnouncements();
  await user.click(await screen.findByRole('button', { name: 'Next material operations' }));
  const heading = await screen.findByRole('heading', { name: 'Operation LIVE.1010' });
  expect(document.activeElement).toBe(heading);
  await screen.findByText('Material operations, page 2', { selector: '#announcer-polite' });
  screen.getByText('LIVE.1');
  await user.click(screen.getByRole('button', { name: 'Next jobs' }));
  await screen.findByText('LIVE.26');
  screen.getByRole('link', { name: 'NEXT (NEXT)' });
  await screen.findByRole('heading', { name: 'Operation LIVE.1010' });
  await user.click(screen.getByRole('button', { name: 'Add material to LIVE.1010' }));
  await screen.findAllByRole('option', { name: 'BOX, Box' });
  await user.selectOptions(screen.getByLabelText('Material article'), replacement);
  await user.selectOptions(screen.getByLabelText('Source warehouse'), replacement);
  await user.type(screen.getByLabelText('Total quantity (kg)'), '5');
  await user.click(screen.getByRole('button', { name: 'Save material' }));
  await screen.findByText('Material operations, page 2', { selector: 'span' });
  expect(writes).toMatchObject([{ id: 'later', expectedVersion: 4, quantity: '5' }]);
  expect(document.activeElement).toBe(
    await screen.findByRole('heading', { name: 'Operation LIVE.1010' }),
  );
  await user.click(screen.getByRole('button', { name: 'Previous material operations' }));
  await screen.findByText('Material operations, page 1', { selector: 'span' });
  screen.getByText('LIVE.26');
  screen.getByRole('link', { name: 'NEXT (NEXT)' });
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Operation LIVE.10' }));
});
it('#1196 pages material choices independently and keeps both selections when searches reset', async () => {
  const user = userEvent.setup();
  const writes: unknown[] = [];
  open(
    href,
    undefined,
    null,
    [
      'core.article:read',
      'core.warehouse:read',
      'planning.productionOrder:read',
      'planning.productionOrder:update',
    ],
    writes,
  );
  await user.click(await screen.findByRole('button', { name: 'Add material to LIVE.10' }));
  await user.click(await screen.findByRole('button', { name: 'Next articles' }));
  await screen.findByRole('option', { name: 'PAPER, Later' });
  await user.click(screen.getByRole('button', { name: 'Next warehouses' }));
  await screen.findByRole('option', { name: 'STORES, Later' });
  await user.selectOptions(screen.getByLabelText('Material article'), paper);
  await user.type(screen.getByLabelText(/^Find an article/), 'x');
  await screen.findByText('No matching articles.', { selector: 'p' });
  await user.selectOptions(screen.getByLabelText('Source warehouse'), stores);
  await user.click(screen.getByRole('button', { name: 'Previous warehouses' }));
  await screen.findByRole('option', { name: 'BOX, Box' });
  await user.type(screen.getByLabelText('Total quantity (m)'), '5');
  await user.click(screen.getByRole('button', { name: 'Save material' }));
  await screen.findByText(/Material saved.*could not refresh/i, { selector: 'p' });
  expect(writes).toMatchObject([
    { articleId: paper, expectedStockUnit: 'METRE', sourceWarehouseId: stores },
  ]);
});
it('keeps off-page references and multiline notes, and reports a saved edit when refresh fails', async () => {
  const user = userEvent.setup();
  const writes: unknown[] = [];
  open(
    href,
    undefined,
    null,
    [
      'core.article:read',
      'core.warehouse:read',
      'planning.productionOrder:read',
      'planning.productionOrder:update',
    ],
    writes,
  );
  await user.click(await screen.findByRole('button', { name: 'Edit PAPER on LIVE.10' }));
  await screen.findAllByRole('option', { name: 'BOX, Box' });
  const article = screen.getByLabelText<HTMLSelectElement>('Material article');
  const warehouse = screen.getByLabelText<HTMLSelectElement>('Source warehouse');
  expect(article.value).toBe(paper);
  expect(warehouse.value).toBe(stores);
  expect(screen.getByLabelText<HTMLTextAreaElement>(/^Note/).value).toBe('Keep dry\nStack flat');
  await user.selectOptions(article, replacement);
  await user.type(screen.getByLabelText(/^Find an article/), 'x');
  await user.type(screen.getByLabelText(/^Find a warehouse/), 'x');
  await screen.findByText('No matching warehouses.', { selector: 'p' });
  expect(article.value).toBe(replacement);
  expect(warehouse.value).toBe(stores);
  resetAnnouncements();
  await user.click(screen.getByRole('button', { name: 'Save material' }));
  await screen.findByText(/Material saved.*could not refresh/i, { selector: 'p' });
  await screen.findByText(/Material saved.*could not refresh/i, {
    selector: '#announcer-assertive',
  });
  await screen.findByText('Material saved. Refreshing the list…', {
    selector: '#announcer-polite',
  });
  await user.click(screen.getByRole('button', { name: 'Next jobs' }));
  await screen.findByText('LIVE.26');
  screen.getByText(/Material saved.*could not refresh/i, { selector: 'p' });
  expect(screen.queryByRole('button', { name: 'Save material' })).toBeNull();
  expect(writes).toMatchObject([
    {
      materialId: lineId,
      articleId: replacement,
      expectedStockUnit: 'KILOGRAM',
      sourceWarehouseId: stores,
      note: 'Keep dry\nStack flat',
    },
  ]);
});

it('keeps the released jobs page when reopening a copied link', async () => {
  const user = userEvent.setup();
  const router = open(href);
  await user.click(await screen.findByRole('button', { name: 'Next jobs' }));
  await screen.findByText('LIVE.26');
  const copied = router.state.location.href;
  cleanup();
  open(copied);
  await screen.findByText('Page 2');
  await screen.findByText('LIVE.26');
  expect(screen.getByText('Hard lock')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Previous jobs' }));
  await screen.findByText('LIVE.1');
});
it('keeps the jobs visible when article permission is missing', async () => {
  open(href, 'core.forbidden');
  await screen.findByText('Article not available to you');
  screen.getByText('No priority');
  await screen.findByText('LIVE.1');
  expect(screen.getAllByText('1 234,500001 m')).toHaveLength(2);
  screen.getByText('Unknown');
});
it('distinguishes a late saved plan from an on-time one', async () => {
  open(href, undefined, 3600);
  await screen.findByText('Late by 1 h');
  cleanup();
  open(href, undefined, 0);
  await screen.findByText('On time');
});
it('#1110 shows a positive delay shorter than one second', async () => {
  open(href, undefined, 0.001);
  await screen.findByText('Late by less than 1 second');
});
it('offers a retry when resolving the article fails unexpectedly', async () => {
  open(href, 'core.internal');
  await screen.findByText('Could not load the order');
  expect(screen.queryByText('Article not available to you')).toBeNull();
});
