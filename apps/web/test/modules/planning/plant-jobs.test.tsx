// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { planningLinks } from '@northmes/planning-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it } from 'vitest';
import { shellModules } from '../../../src/modules.ts';
import { companies, fakeApi, Refusal, renderShellAt, viewer } from '../../settings-fixtures.tsx';

afterEach(cleanup);

it('sends 2,000 machines and 2,000 articles with the page query and cursor under 100,000 bytes', async () => {
  const access = viewer(
    [
      'planning.productionOrder:read',
      'core.article:read',
      'core.equipment:read',
      'core.calendar:read',
    ],
    [],
  );
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
  });
  const equipment = Array.from({ length: 2000 }, () => crypto.randomUUID());
  const article = Array.from({ length: 2000 }, () => crypto.randomUUID());
  const after = 'a'.repeat(2048);
  const router = renderShellAt(
    planningLinks.jobOrders(
      { plant: 'plant-a' },
      {
        source: 'plant',
        equipment: equipment.join(','),
        article: article.join(','),
        page: '2',
        after,
        status: 'planned,active,paused,finished,cancelled',
        late: '1',
        q: '鋼'.repeat(100),
      },
    ).href,
    shellModules,
    api,
  );
  await waitFor(() => expect(api.seen.some((r) => r.operationName === 'PlantJobPage')).toBe(true), {
    timeout: 15000,
  });
  const body = api.fetch.mock.calls
    .flatMap(([, init]) => (init?.body ? [String(init.body)] : []))
    .find((text) => JSON.parse(text).operationName === 'PlantJobPage');
  if (!body) throw new Error('Missing job page');
  expect(new TextEncoder().encode(body).length).toBeLessThan(100_000);
  const { query, variables } = JSON.parse(body);
  expect(query).toContain('planningJobOrderFacets');
  expect(variables.after).toBe(after);
  const hex = (text: string) =>
    Array.from(atob(text), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  expect(hex(variables.equipmentPacked)).toBe(equipment.join('').replaceAll('-', ''));
  expect(hex(variables.articlePacked)).toBe(article.join('').replaceAll('-', ''));
  await waitFor(() => expect(router.state.location.hash).toContain('job-filters='));
  const href = router.state.location.href;
  expect(new TextEncoder().encode(href.split('#')[0]).length).toBeLessThan(8192);
  cleanup();
  const reopened = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'next' } }),
    WorkloadClock: () => ({ planningWorkloadClock: null }),
  });
  renderShellAt(href, shellModules, reopened);
  await waitFor(() =>
    expect(reopened.seen.find((r) => r.operationName === 'PlantJobPage')?.variables).toEqual(
      variables,
    ),
  );
  await userEvent.click(await screen.findByRole('tab', { name: 'Workload' }));
  await screen.findByText('No plant calendar');
  await userEvent.click(screen.getByRole('tab', { name: 'Jobs' }));
  await waitFor(() => {
    const pages = reopened.seen.filter((r) => r.operationName === 'PlantJobPage');
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.at(-1)?.variables).toEqual(variables);
  });
});

it.each([
  ['article', 'after'],
  ['equipment', 'before'],
] as const)(
  'starts on page one when the shared %s filter is forbidden, ignoring %s',
  async (removed, direction) => {
    const canReadArticle = removed === 'equipment';
    const access = viewer(
      [
        'planning.productionOrder:read',
        canReadArticle ? 'core.article:read' : 'core.equipment:read',
      ],
      [],
    );
    const api = fakeApi({
      CoreCompanies: companies,
      CoreViewer: () => access,
      PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
      TimelineMachines: () => ({
        coreEquipmentList: { edges: [], pageInfo: { hasNextPage: false } },
      }),
      PlantJobPage: () => ({
        machineCounts: [],
        articleCounts: [],
        statusCounts: [],
        planningJobOrders: {
          totalCount: 0,
          pageInfo: { hasNextPage: false, hasPreviousPage: false },
          edges: [],
        },
      }),
    });
    const article = crypto.randomUUID();
    const base = {
      source: 'plant',
      view: 'table',
      q: 'Saw',
      sort: '-job',
      status: 'planned,paused',
    };
    const router = renderShellAt(
      planningLinks.board(
        { plant: 'plant-a' },
        {
          ...base,
          article,
          equipment: 'none',
          late: '1',
          page: '3',
          [direction]: 'stale',
        },
      ).href,
      shellModules,
      api,
    );
    await waitFor(() =>
      expect(api.seen.find((r) => r.operationName === 'PlantJobPage')?.variables).toMatchObject({
        after: null,
        before: null,
        equipmentIds: canReadArticle ? null : ['none'],
        articleIds: canReadArticle ? [article] : null,
        statuses: ['planned', 'paused'],
        search: 'Saw',
        late: true,
      }),
    );
    await screen.findByText('No job orders match these filters');
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        ...base,
        late: 1,
        ...(canReadArticle ? { article } : { equipment: 'none' }),
      }),
    );
  },
);

it('#1184 narrows an oversized shared Late only view by machine before any page succeeds', async () => {
  const access = viewer(['planning.productionOrder:read', 'core.equipment:read'], []);
  const machine = crypto.randomUUID();
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    TimelineMachines: () => ({
      coreEquipmentList: {
        pageInfo: { hasNextPage: false },
        edges: [{ node: { id: machine, name: 'Bench', code: 'M1' } }],
      },
    }),
    PlantJobPage: ({ equipmentIds }) =>
      Array.isArray(equipmentIds) && equipmentIds.includes(machine)
        ? {
            machineCounts: [{ value: machine, count: 0 }],
            statusCounts: [],
            planningJobOrders: {
              totalCount: 0,
              pageInfo: { hasNextPage: false, hasPreviousPage: false },
              edges: [],
            },
          }
        : new Refusal({
            message: 'Too many orders',
            extensions: { code: 'BAD_USER_INPUT', errorCode: 'planning.job_order_limit' },
          }),
  });
  renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', late: '1' }).href,
    shellModules,
    api,
  );
  await screen.findByText('Too many orders to compare');
  await screen.findByText(/Machine counts unavailable/, { selector: '#announcer-polite' });
  await userEvent.click(screen.getByRole('button', { name: 'Machine' }));
  await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Bench (M1)' }));
  await waitFor(() =>
    expect(
      api.seen.filter((r) => r.operationName === 'PlantJobPage').at(-1)?.variables,
    ).toMatchObject({ equipmentIds: [machine], late: true }),
  );
  await screen.findByText(/Filter counts available again/, { selector: '#announcer-polite' });
});

it('ADR0091 reads the job, language-tagged article name and code before the operation after a plant search', async () => {
  const access = viewer(['planning.productionOrder:read', 'core.article:read'], []);
  const api = fakeApi({
    CoreCompanies: () => ({
      coreCompanies: companies().coreCompanies.map((company) => ({
        ...company,
        dataLanguage: 'sv',
      })),
    }),
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    PlantJobPage: ({ search, article, after }) => {
      const match = search === 'AcKe' && article && after === null;
      return {
        planningJobOrders: {
          totalCount: match ? 1 : 0,
          pageInfo: { hasNextPage: false, hasPreviousPage: false },
          edges: match
            ? [
                {
                  node: {
                    id: 'job',
                    displayNumber: 'LIVE.1',
                    name: 'Saw',
                    sequence: 1,
                    quantity: '3',
                    productionOrderId: crypto.randomUUID(),
                    status: 'planned',
                    equipmentId: null,
                    setupStartAt: null,
                    endAt: null,
                    draftStatus: null,
                    softLock: null,
                    productionOrder: {
                      stockUnit: null,
                      lateFacts: { delayS: null },
                      article: { id: crypto.randomUUID(), code: 'AX-78', name: 'Bracket' },
                    },
                  },
                },
              ]
            : [],
        },
      };
    },
  });
  const router = renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', page: '2', after: 'abc' })
      .href,
    shellModules,
    api,
  );
  await screen.findByText('No jobs on this page');
  await userEvent.type(screen.getByRole('searchbox', { name: 'Search job orders' }), 'AcKe');
  const row = within(await screen.findByRole('row', { name: /LIVE\.1/ }));
  expect(router.state.location.search).toEqual({ source: 'plant', q: 'AcKe' });
  expect(row.getByRole('button', { name: 'Filter by article AX-78' })).toBeTruthy();
  expect(row.getByText('Bracket').getAttribute('lang')).toBe('sv');
  expect(screen.getByText('1 matching job')).toBeTruthy();
  const table = within(screen.getByRole('region', { name: 'Job orders, scrolls sideways' }));
  expect(table.getByRole('row', { name: /^LIVE\.1 Bracket AX-78 Saw 1 / })).toBeTruthy();
});

it('ADR0091 splits setup starts at Stockholm midnight before a default calendar exists', async () => {
  const access = viewer(['planning.productionOrder:read', 'core.calendar:read'], []);
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    PlantJobPage: () => ({
      coreCalendars: [],
      planningJobOrders: {
        totalCount: 3,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: ['2030-01-06T22:15', '2030-01-06T23:15', '2036-01-06T22:15'].map((time, i) => ({
          node: {
            id: `job${i}`,
            displayNumber: `SAW.${i}`,
            name: 'Saw',
            sequence: i,
            quantity: '3',
            productionOrderId: 'order',
            status: 'planned',
            equipmentId: 'machine',
            groupCount: 1,
            startDayTimeZone: 'Europe/Stockholm',
            setupStartAt: `${time}:00Z`,
            endAt: null,
            softLock: null,
            productionOrder: null,
          },
        })),
      },
    }),
  });
  renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', group: 'startDay' }).href,
    shellModules,
    api,
  );
  await screen.findByText('SAW.1', {}, { timeout: 15000 });
  expect(screen.getAllByRole('rowheader').map((header) => header.textContent)).toEqual([
    '2030-01-06 1 job order',
    '2030-01-07 1 job order',
    '2036-01-06 1 job order',
  ]);
  expect(screen.getByRole('row', { name: /SAW\.1/ }).textContent).toContain('2030-01-07 00:15');
});

it('ADR0091 keeps group totals and separate collapsed groups on a shared plant table', async () => {
  const access = viewer(
    [
      'planning.productionOrder:read',
      'core.calendar:read',
      'core.equipment:read',
      'planning.jobOrder:lock',
    ],
    [],
  );
  const machine = crypto.randomUUID();
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    TimelineMachines: () => ({
      coreEquipmentList: {
        pageInfo: { hasNextPage: false },
        edges: [{ node: { id: machine, name: 'Bench', code: 'M1' } }],
      },
    }),
    PlantJobPage: () => ({
      coreCalendars: [{ isDefault: true, timeZone: 'Europe/Stockholm' }],
      planningJobOrders: {
        totalCount: 27,
        pageInfo: { hasNextPage: false, hasPreviousPage: true },
        edges: [machine, null].map((equipmentId, i) => ({
          node: {
            id: `job${i}`,
            displayNumber: `LIVE.${i}`,
            name: 'Saw',
            sequence: i,
            quantity: '3',
            productionOrderId: 'order',
            status: 'planned',
            equipmentId,
            groupCount: i ? 1 : 26,
            setupStartAt: i ? null : '2030-01-06T23:15:00Z',
            endAt: null,
            softLock: null,
            productionOrder: null,
          },
        })),
      },
    }),
  });
  const base = { source: 'plant', view: 'table', q: 'Saw', sort: '-job', status: 'planned' };
  const router = renderShellAt(
    planningLinks.board(
      { plant: 'plant-a' },
      { ...base, group: 'equipment', page: '2', after: 'abc' },
    ).href,
    shellModules,
    api,
  );
  await screen.findByRole('button', { name: 'Bench (M1) 26 job orders' });
  const none = () => screen.getByRole('button', { name: 'Not placed 1 job order' });
  await userEvent.click(none());
  expect(screen.queryByText('LIVE.1')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Group by: Machine' }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Start day' }));
  await userEvent.keyboard('{Escape}');
  await screen.findByRole('button', { name: '2030-01-07 26 job orders' });
  expect(none().getAttribute('aria-expanded')).toBe('true');
  expect(router.state.location.search).toEqual({ ...base, group: 'startDay' });
  expect(
    api.seen.filter((r) => r.operationName === 'PlantJobPage').at(-1)?.variables,
  ).toMatchObject({
    after: null,
    draft: true,
    sort: [
      { field: 'START_DAY', direction: 'ASC' },
      { field: 'NUMBER', direction: 'DESC' },
    ],
  });
  await userEvent.click(screen.getByRole('button', { name: 'Group by: Start day' }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Machine' }));
  await userEvent.keyboard('{Escape}');
  await screen.findByRole('button', { name: 'Bench (M1) 26 job orders' });
  expect(none().getAttribute('aria-expanded')).toBe('false');
  await userEvent.click(screen.getByRole('button', { name: 'Group by: Machine' }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'No grouping' }));
  await userEvent.keyboard('{Escape}');
  await screen.findByText('LIVE.1');
  expect(screen.queryByRole('rowheader')).toBeNull();
  expect(router.state.location.search).toEqual(base);
  const header = (name: string) => screen.getByRole('columnheader', { name });
  await userEvent.click(within(header('End')).getByRole('button'));
  await waitFor(() => expect(header('End').getAttribute('aria-sort')).toBe('ascending'));
  expect(router.state.location.search).toEqual({ ...base, sort: 'end' });
  const lastSort = () =>
    api.seen.filter((r) => r.operationName === 'PlantJobPage').at(-1)?.variables.sort;
  expect(lastSort()).toEqual([{ field: 'END', direction: 'ASC' }]);
  await userEvent.click(within(header('Machine')).getByRole('button'));
  await waitFor(() => expect(header('Machine').getAttribute('aria-sort')).toBe('ascending'));
  expect(lastSort()).toEqual([{ field: 'EQUIPMENT', direction: 'ASC' }]);
  await userEvent.click(screen.getByRole('button', { name: 'Group by' }));
  await userEvent.click(screen.getByRole('menuitemradio', { name: 'Machine' }));
  await userEvent.keyboard('{Escape}');
  await screen.findByRole('button', { name: 'Bench (M1) 26 job orders' });
  await userEvent.click(within(header('Machine')).getByRole('button'));
  await waitFor(() => expect(header('Machine').getAttribute('aria-sort')).toBe('descending'));
  expect(router.state.location.search).toEqual({ ...base, group: 'equipment', sort: '-machine' });
  expect(lastSort()).toEqual([{ field: 'EQUIPMENT', direction: 'DESC' }]);
});

it('ADR0091 drops a shared machine grouping and its cursor without machine access', async () => {
  const access = viewer(['planning.productionOrder:read', 'planning.jobOrder:lock'], []);
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    PlantJobPage: () => ({
      planningJobOrders: {
        totalCount: 1,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: [
          {
            node: {
              id: 'job',
              displayNumber: 'LIVE.1',
              name: 'Saw',
              sequence: 1,
              quantity: '3',
              productionOrderId: 'order',
              status: 'planned',
              equipmentId: 'saw',
              setupStartAt: '2030-01-07T08:00:00Z',
              endAt: '2030-01-07T08:10:00Z',
              draftStatus: 'STALE',
              softLock: null,
              productionOrder: null,
            },
          },
        ],
      },
    }),
  });
  const router = renderShellAt(
    planningLinks.jobOrders(
      { plant: 'plant-a' },
      { source: 'plant', group: 'equipment', sort: '-machine', page: '2', after: 'abc' },
    ).href,
    shellModules,
    api,
  );
  await screen.findByText('My draft (STALE)');
  await waitFor(() => expect(router.state.location.search).toEqual({ source: 'plant' }));
  expect(screen.queryByRole('button', { name: /^Group by/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^(Machine|Article)$/ })).toBeNull();
  expect(api.seen.find((r) => r.operationName === 'PlantJobPage')?.variables).toMatchObject({
    after: null,
    sort: [{ field: 'START', direction: 'ASC' }],
  });
});

it('ADR0091 identifies unavailable machine counts without reporting zero or losing the chip', async () => {
  const access = viewer(['planning.productionOrder:read', 'core.equipment:read'], []);
  const machine = crypto.randomUUID();
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    TimelineMachines: () => ({
      coreEquipmentList: {
        pageInfo: { hasNextPage: false },
        edges: [{ node: { id: machine, name: 'Bench', code: 'M1' } }],
      },
    }),
    PlantJobPage: ({ late }) => ({
      machineCounts: late ? null : [],
      statusCounts: [{ value: 'planned', count: 1 }],
      planningJobOrders: {
        totalCount: 0,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: [],
      },
    }),
  });
  const router = renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', late: '1', equipment: 'none' })
      .href,
    shellModules,
    api,
  );
  await screen.findByText('No job orders match these filters', {}, { timeout: 15000 });
  const notice = screen.getByText(/Machine counts unavailable/, { selector: 'p' });
  expect(notice.closest('[role="status"],[aria-live]')).toBeNull();
  await screen.findByText(/Machine counts unavailable/, { selector: '#announcer-polite' });
  expect(screen.queryByText('0')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Machine, 1 selected' }));
  expect(
    screen.getByRole('menuitemcheckbox', { name: 'Not placed' }).getAttribute('aria-checked'),
  ).toBe('true');
  const bench = await screen.findByRole('menuitemcheckbox', { name: 'Bench (M1)' });
  expect(bench.getAttribute('aria-checked')).toBe('false');
  await userEvent.click(bench);
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(router.state.location.search).toEqual({
      source: 'plant',
      late: 1,
      equipment: `${machine},none`,
    }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Remove the machine filter' }));
  await waitFor(() => expect(router.state.location.search).toEqual({ source: 'plant', late: 1 }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Late only' }));
  await screen.findByText(/Filter counts available again/, { selector: '#announcer-polite' });
  expect(screen.queryByText(/Machine counts unavailable/, { selector: 'p' })).toBeNull();
});

it('ADR0091 shows the saved delay and offers Move only for the current draft placement', async () => {
  const access = viewer(
    [
      'planning.productionOrder:read',
      'planning.jobOrder:lock',
      'core.calendar:read',
      'core.equipment:read',
      'core.equipmentGroup:read',
      'core.routing:read',
    ],
    [],
  );
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    TimelineMachines: () => ({
      coreEquipmentList: { edges: [], pageInfo: { hasNextPage: false } },
    }),
    PlantJobPage: ({ draft }) => ({
      coreCalendars: [{ isDefault: true, timeZone: 'UTC' }],
      planningJobOrders: {
        totalCount: 4,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: ['STALE', 'OK', 'OK', 'OK'].map((status, index) => ({
          node: {
            id: `job-${index}`,
            displayNumber: `LIVE.${index + 1}`,
            name: 'Saw',
            sequence: 1,
            quantity: '1234.500001',
            productionOrderId: crypto.randomUUID(),
            status: 'planned',
            operation: { isLocked: index === 2 },
            equipmentId: draft ? 'saw' : null,
            setupStartAt: '2030-01-07T08:00:00Z',
            endAt: '2030-01-07T08:10:00Z',
            draftStatus: draft ? status : null,
            draftSplitQuantity: draft && index === 3 ? '2.125000' : null,
            softLock: null,
            productionOrder: {
              stockUnit: null,
              deadlineDate: '2030-01-07',
              deadlineTime: index === 3 ? '14:05' : null,
              lateFacts: { deadlineAt: null, delayS: 3600 },
            },
          },
        })),
      },
    }),
  });
  renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', group: 'equipment' }).href,
    shellModules,
    {
      fetch: async (url, init) => {
        const response = await api.fetch(url, init);
        if (!String(url).includes('/web/modules?')) return response;
        const data = await response.json();
        data.plant.presentation.numberFormat = 'commaPoint';
        data.plant.presentation.dateFormat = 'dmyDot';
        data.plant.presentation.hourCycle = 'h12';
        return Response.json(data);
      },
    },
  );
  expect(await screen.findByRole('link', { name: 'Move LIVE.2' })).toBeTruthy();
  const split = within(screen.getByRole('row', { name: /LIVE\.4/ }));
  expect(split.getByText('My draft: split 2.125 into a new job')).toBeTruthy();
  expect(split.getByRole('cell', { name: '1,234.500001' })).toBeTruthy();
  expect(split.queryByRole('link', { name: /^Move/ })).toBeNull();
  expect(split.getByText(/^07\.01\.2030 8:10 am\b/)).toBeTruthy();
  expect(split.getByText('07.01.2030 2:05 pm')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Group by: Machine' })).toBeTruthy();
  const locked = within(screen.getByRole('row', { name: /LIVE\.3/ }));
  expect(locked.getByText(/Hard lock/)).toBeTruthy();
  expect(locked.getByText('My draft')).toBeTruthy();
  expect(locked.queryByRole('link', { name: /^Move/ })).toBeNull();
  const row = within(screen.getByRole('row', { name: /LIVE\.1/ }));
  expect(row.queryByRole('link', { name: /^Move/ })).toBeNull();
  expect(row.getByText('My draft (STALE)')).toBeTruthy();
  expect(row.getByText('Assigned')).toBeTruthy();
  expect(row.getByText(/^07\.01\.2030 8:00 am\b/)).toBeTruthy();
  expect(row.getByText(/^07\.01\.2030 8:10 am\b/)).toBeTruthy();
  expect(row.getByText('07.01.2030 (unresolved)')).toBeTruthy();
  expect(row.getByText('Late by 1 h')).toBeTruthy();
  expect(row.getByRole('button', { name: 'Late facts for LIVE.1' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Article' })).toBeNull();
});

it('ADR0091 edits a shared plant table link and clears only the menus', async () => {
  const access = viewer(['planning.productionOrder:read', 'core.article:read'], []);
  const article = crypto.randomUUID();
  const second = crypto.randomUUID();
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    PlantJobPage: () => ({
      statusCounts: [
        { value: 'planned', count: 47 },
        { value: 'finished', count: 3 },
      ],
      articleCounts: [
        { value: article, code: 'Plate', count: 50 },
        { value: second, code: 'Tube', count: 14 },
      ],
      planningJobOrders: {
        totalCount: 0,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: [],
      },
    }),
  });
  const base = { source: 'plant', view: 'table', q: 'Saw', late: 1, sort: '-job' };
  const router = renderShellAt(
    planningLinks.board(
      { plant: 'plant-a' },
      { ...base, late: '1', article, status: 'planned', page: '2', after: 'abc' },
    ).href,
    shellModules,
    api,
  );
  await screen.findByText('No jobs on this page');
  expect(screen.queryByRole('button', { name: 'Machine' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Status, 1 selected' }));
  await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Finished 3' }));
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(router.state.location.search).toEqual({ ...base, article, status: 'planned,finished' }),
  );
  expect(
    api.seen.filter((r) => r.operationName === 'PlantJobPage').at(-1)?.variables,
  ).toMatchObject({ statuses: ['planned', 'finished'], articleIds: [article], after: null });
  await userEvent.click(screen.getByRole('button', { name: 'Remove the status filter' }));
  await waitFor(() => expect(router.state.location.search).toEqual({ ...base, article }));
  await userEvent.click(screen.getByRole('button', { name: 'Article, 1 selected' }));
  await userEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Tube 14' }));
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(router.state.location.search).toEqual({ ...base, article: `${article},${second}` }),
  );
  await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  await waitFor(() => expect(router.state.location.search).toEqual(base));
  expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search job orders' }));
});

it('ADR0091 names machines without group access and combines a placement with Not placed', async () => {
  const access = viewer(['planning.productionOrder:read', 'core.equipment:read'], []);
  const machine = crypto.randomUUID();
  const api = fakeApi({
    CoreCompanies: companies,
    CoreViewer: () => access,
    PlantJobAccess: () => ({ ...access, planningBoardChanges: { cursor: 'start' } }),
    TimelineMachines: ({ groups }) => ({
      coreEquipmentList: {
        pageInfo: { hasNextPage: false },
        edges: groups === false ? [{ node: { id: machine, name: 'Bench', code: 'M1' } }] : [],
      },
    }),
    PlantJobPage: () => ({
      statusCounts: [],
      machineCounts: [
        { value: machine, count: 26 },
        { value: 'none', count: 4 },
      ],
      planningJobOrders: {
        totalCount: 0,
        pageInfo: { hasNextPage: false, hasPreviousPage: false },
        edges: [],
      },
    }),
  });
  const router = renderShellAt(
    planningLinks.jobOrders({ plant: 'plant-a' }, { source: 'plant', equipment: 'none' }).href,
    shellModules,
    api,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Machine, 1 selected' }));
  await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Bench (M1) 26' }));
  await userEvent.keyboard('{Escape}');
  await waitFor(() =>
    expect(router.state.location.search).toEqual({ source: 'plant', equipment: `${machine},none` }),
  );
});
