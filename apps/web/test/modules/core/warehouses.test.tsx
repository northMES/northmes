// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { coreLinks } from '@northmes/core-contracts';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { GraphQLError } from 'graphql';
import { afterEach, expect, it } from 'vitest';
import { CoreArchiveWarehouse } from '../../../src/modules/core/screens/warehouses/archive-warehouse.graphql.ts';
import { CoreCreateWarehouse } from '../../../src/modules/core/screens/warehouses/create-warehouse.graphql.ts';
import { CoreRestoreWarehouse } from '../../../src/modules/core/screens/warehouses/restore-warehouse.graphql.ts';
import { CoreUpdateWarehouse } from '../../../src/modules/core/screens/warehouses/update-warehouse.graphql.ts';
import { CoreWarehouses } from '../../../src/modules/core/screens/warehouses/warehouses.graphql.ts';
import { politeRegionId } from '../../../src/ui/lib/announce.ts';
import {
  companiesQuery,
  companyId,
  idOf,
  plantA,
  plantB,
  settingsViewerQuery,
} from './access-fixtures.ts';
import { holdRequests, renderCoreAt } from './core-app.tsx';
// Load the lazy route bundle before the first assertion starts its timeout.
import '../../../src/modules/core/screens.ts';

afterEach(cleanup);
async function announced(message: string) {
  await waitFor(() => expect(document.getElementById(politeRegionId)?.textContent).toBe(message));
}
const href = coreLinks.settings.warehouses({ plant: 'plant-a' }).href;
const row = {
  __typename: 'Warehouse',
  id: idOf('warehouse'),
  code: 'WH-8',
  name: 'Receiving',
  version: 7,
  plantId: plantA.id,
  archivedAt: null as string | null,
};
function list(name = row.name, filters = {}, version = row.version) {
  return {
    request: {
      query: CoreWarehouses,
      variables: { companyId, includeArchived: false, ...filters },
    },
    result: {
      data: {
        coreWarehouses: {
          totalCount: 1,
          pageInfo: {
            hasNextPage: false,
            hasPreviousPage: false,
            startCursor: 'a',
            endCursor: 'a',
          },
          edges: [{ node: { ...row, name, version } }],
        },
      },
    },
  };
}

it('E06-S07 a company reader sees the filtered mapping without inventory or management actions', async () => {
  const router = renderCoreAt(
    '/acme/plant-a/settings/warehouses?plant=plant-a&q=Rec&source=plant',
    [
      companiesQuery(),
      settingsViewerQuery(['core.warehouse:read']),
      list(row.name, { plantId: plantA.id, search: 'Rec' }),
      list(row.name, { plantId: plantA.id, search: 'Rec', includeArchived: true }),
    ],
    { companyScoped: true },
  );
  const record = await screen.findByRole('row', { name: /WH-8.*Receiving.*Plant A/ });
  const filter = screen.getByRole('combobox', { name: 'Filter by plant' });
  expect(screen.getByText('Filter by plant').getAttribute('for')).toBe(filter.id);
  expect(within(record).queryByRole('button')).toBeNull();
  expect(screen.queryByRole('button', { name: 'New warehouse' })).toBeNull();
  expect(screen.queryByText('Stock rows')).toBeNull();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
  await waitFor(() =>
    expect(router.state.location.search).toEqual({
      plant: 'plant-a',
      q: 'Rec',
      source: 'plant',
      archived: 1,
    }),
  );
});

it('E06-S07 moving a warehouse out of the filtered plant returns focus to the heading', async () => {
  const filters = { plantId: plantA.id };
  const empty = list(row.name, filters);
  empty.result.data.coreWarehouses.edges = [];
  empty.result.data.coreWarehouses.totalCount = 0;
  renderCoreAt(`${href}?plant=plant-a`, [
    companiesQuery(true),
    settingsViewerQuery(['core.warehouse:read', 'core.warehouse:update']),
    list(row.name, filters),
    {
      request: {
        query: CoreUpdateWarehouse,
        variables: {
          input: {
            id: row.id,
            code: row.code,
            name: row.name,
            plantId: plantB.id,
            expectedVersion: 7,
          },
        },
      },
      result: { data: { coreUpdateWarehouse: { id: row.id, version: 8 } } },
    },
    empty,
  ]);
  const user = userEvent.setup();
  const edit = await screen.findByRole('button', { name: 'Edit, WH-8' });
  edit.focus();
  await user.keyboard('{Enter}');
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Plant' }), plantB.id);
  screen.getByRole('button', { name: 'Save warehouse' }).focus();
  await user.keyboard('{Enter}');
  await screen.findByText('No warehouses match these filters');
  const heading = screen.getByRole('heading', { name: 'Warehouses' });
  await waitFor(() => expect(document.activeElement === heading).toBe(true));
});

it('E06-S07 archiving the last row returns focus to the heading and announces the archive', async () => {
  const empty = list();
  empty.result.data.coreWarehouses.edges = [];
  empty.result.data.coreWarehouses.totalCount = 0;
  renderCoreAt(href, [
    companiesQuery(),
    settingsViewerQuery(['core.warehouse:read', 'core.warehouse:archive']),
    list(),
    {
      request: {
        query: CoreArchiveWarehouse,
        variables: { input: { id: row.id, expectedVersion: 7 } },
      },
      result: { data: { coreArchiveWarehouse: { id: row.id, version: 8 } } },
    },
    empty,
  ]);
  const user = userEvent.setup();
  const archive = await screen.findByRole('button', { name: 'Archive, WH-8' });
  archive.focus();
  await user.keyboard('{Enter}');
  await user.click(await screen.findByRole('button', { name: 'Archive warehouse' }));
  await screen.findByText('No warehouses yet');
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Warehouses' })),
  );
  await announced('Warehouse WH-8 archived');
});

it('E06-S07 restoring a warehouse announces the active record', async () => {
  const filters = { includeArchived: true };
  const archived = list(row.name, filters);
  archived.result.data.coreWarehouses.edges = [
    { node: { ...row, archivedAt: '2026-12-01T00:00:00Z' } },
  ];
  renderCoreAt(`${href}?archived=1`, [
    companiesQuery(),
    settingsViewerQuery(['core.warehouse:read', 'core.warehouse:archive']),
    archived,
    {
      request: {
        query: CoreRestoreWarehouse,
        variables: { input: { id: row.id, expectedVersion: 7 } },
      },
      result: { data: { coreRestoreWarehouse: { id: row.id, version: 8 } } },
    },
    list(row.name, filters, 8),
  ]);
  await userEvent.click(await screen.findByRole('button', { name: 'Restore, WH-8' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Restore warehouse' }));
  await screen.findByRole('button', { name: 'Archive, WH-8' });
  await announced('Warehouse WH-8 restored');
});

it('E06-S07 a direct visit without company read permission shows a way back', async () => {
  renderCoreAt(href, [companiesQuery(), settingsViewerQuery([])]);
  await screen.findByRole('heading', { name: 'No access to Warehouses' });
  expect(screen.getByRole('link', { name: 'Go to Settings' })).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
});

it('E06-S07 company settings send companyId and the mapped plant without a scope selector', async () => {
  const user = userEvent.setup();
  const sent: unknown[] = [];
  renderCoreAt(href, [
    companiesQuery(),
    settingsViewerQuery(['core.warehouse:read', 'core.warehouse:create']),
    list(),
    {
      request: { query: CoreCreateWarehouse, variables: () => true },
      result: (variables) => {
        sent.push(variables);
        return { data: { coreCreateWarehouse: { ...variables.input, version: 1 } } };
      },
    },
    list(),
  ]);
  await user.click(await screen.findByRole('button', { name: 'New warehouse' }));
  const dialog = within(await screen.findByRole('dialog'));
  await user.type(dialog.getByRole('textbox', { name: 'Code' }), 'WH-9');
  await user.type(dialog.getByRole('textbox', { name: 'Name' }), 'Returns');
  await user.selectOptions(dialog.getByRole('combobox', { name: 'Plant' }), plantA.id);
  await user.click(dialog.getByRole('button', { name: 'Save warehouse' }));
  await waitFor(() =>
    expect(sent).toEqual([
      {
        input: {
          id: expect.any(String),
          code: 'WH-9',
          name: 'Returns',
          companyId,
          plantId: plantA.id,
        },
      },
    ]),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await announced('Warehouse WH-9 created');
});

it('E06-S07 a changed retry after a lost create response keeps the unsaved draft', async () => {
  const user = userEvent.setup();
  let firstId: string | undefined;
  renderCoreAt(href, [
    companiesQuery(),
    settingsViewerQuery(['core.warehouse:read', 'core.warehouse:create']),
    list(),
    {
      request: {
        query: CoreCreateWarehouse,
        variables: ({ input }) => {
          firstId = input.id;
          return input.name === 'Receiving';
        },
      },
      error: new Error('Response lost'),
    },
    {
      request: {
        query: CoreCreateWarehouse,
        variables: ({ input }) => !!firstId && input.id === firstId && input.name === 'Packing',
      },
      result: () => ({
        data: { coreCreateWarehouse: { ...row, id: firstId, code: 'WH-9', version: 1 } },
      }),
    },
    list(),
  ]);
  await user.click(await screen.findByRole('button', { name: 'New warehouse' }));
  const dialog = within(await screen.findByRole('dialog'));
  const name = dialog.getByRole('textbox', { name: 'Name' });
  const save = dialog.getByRole('button', { name: 'Save warehouse' });
  await user.type(dialog.getByRole('textbox', { name: 'Code' }), 'WH-9');
  await user.type(name, 'Receiving');
  await user.selectOptions(dialog.getByRole('combobox', { name: 'Plant' }), plantA.id);
  await user.click(save);
  await dialog.findByRole('group', { name: 'Could not save the warehouse' });
  await user.clear(name);
  await user.type(name, 'Packing');
  await user.click(save);
  await screen.findByText(/earlier save.*Receiving/);
  expect(dialog.getByDisplayValue('Packing')).toBe(name);
});

it('E06-S07 an editor locks the mapping while saving the displayed version and reads back the new name', async () => {
  const held = holdRequests((op) => op.operationName === 'CoreUpdateWarehouse');
  const router = renderCoreAt(
    href,
    [
      companiesQuery(),
      settingsViewerQuery(['core.warehouse:read', 'core.warehouse:update']),
      list(),
      {
        request: {
          query: CoreUpdateWarehouse,
          variables: {
            input: {
              id: row.id,
              expectedVersion: 7,
              code: row.code,
              name: 'Packing',
              plantId: plantA.id,
            },
          },
        },
        result: { data: { coreUpdateWarehouse: { id: row.id, version: 8 } } },
      },
      list('Packing', {}, 8),
    ],
    { hold: held.link },
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Edit, WH-8' }));
  const name = await screen.findByRole('textbox', { name: 'Name' });
  await userEvent.clear(name);
  await userEvent.type(name, 'Packing');
  await userEvent.click(screen.getByRole('button', { name: 'Save warehouse' }));
  try {
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole('button', { name: 'Save warehouse' }).getAttribute('aria-busy')).toBe(
      'true',
    );
    expect(name.matches(':disabled')).toBe(true);
    expect(dialog.getByRole('textbox', { name: 'Code' }).matches(':disabled')).toBe(true);
    expect(dialog.getByRole('combobox', { name: 'Plant' }).matches(':disabled')).toBe(true);
    expect(dialog.getByRole('button', { name: 'Cancel' }).matches(':disabled')).toBe(true);
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    await act(async () => {
      router.history.push(coreLinks.articles({ plant: 'plant-a' }).href);
    });
    expect(router.history.location.pathname).toBe(href);
  } finally {
    held.release();
  }
  await screen.findByRole('cell', { name: 'Packing' });
  await announced('Warehouse WH-8 updated');
});

it('E06-S07 a duplicate code focuses the summary and keeps the edit for correction', async () => {
  const user = userEvent.setup();
  const change = (code: string) => ({
    query: CoreUpdateWarehouse,
    variables: {
      input: { id: row.id, code, name: 'Outbound', plantId: plantA.id, expectedVersion: 7 },
    },
  });
  renderCoreAt(href, [
    companiesQuery(),
    settingsViewerQuery(['core.warehouse:read', 'core.warehouse:update']),
    list(),
    {
      request: change('TAKEN'),
      result: {
        errors: [
          new GraphQLError('Code taken', {
            extensions: {
              code: 'CONFLICT',
              errorCode: 'core.code_taken',
              fieldErrors: [{ path: ['code'], code: 'core.code_taken', message: 'Code taken' }],
            },
          }),
        ],
      },
    },
    {
      request: change('WH-8'),
      result: { data: { coreUpdateWarehouse: { id: row.id, version: 8 } } },
    },
    list('Outbound', {}, 8),
  ]);
  await user.click(await screen.findByRole('button', { name: 'Edit, WH-8' }));
  const code = await screen.findByRole('textbox', { name: 'Code' });
  const name = screen.getByRole('textbox', { name: 'Name' });
  const save = screen.getByRole('button', { name: 'Save warehouse' });
  await user.clear(code);
  await user.type(code, 'TAKEN');
  await user.clear(name);
  await user.type(name, 'Outbound');
  await user.click(save);
  const summary = await screen.findByRole('group', { name: 'Could not save the warehouse' });
  await waitFor(() => expect(document.activeElement).toBe(summary));
  expect(screen.getByDisplayValue('TAKEN')).toBe(code);
  expect(screen.getByDisplayValue('Outbound')).toBe(name);
  expect(code.getAttribute('aria-invalid')).toBe('true');
  await user.click(
    within(summary).getByRole('link', {
      name: 'Code TAKEN is already in use here. Choose another code.',
    }),
  );
  expect(document.activeElement).toBe(code);
  await user.clear(code);
  await user.type(code, 'WH-8');
  await user.click(save);
  await screen.findByRole('cell', { name: 'Outbound' });
});

it('E06-S07 a stale edit keeps the draft and cannot reopen the old version while the list refreshes', async () => {
  const user = userEvent.setup();
  let lists = 0;
  const held = holdRequests(
    (operation) => operation.operationName === 'CoreWarehouses' && ++lists === 2,
  );
  const change = (expectedVersion: number) => ({
    query: CoreUpdateWarehouse,
    variables: {
      input: { id: row.id, code: row.code, name: 'Packing', plantId: plantA.id, expectedVersion },
    },
  });
  renderCoreAt(
    href,
    [
      companiesQuery(),
      settingsViewerQuery(['core.warehouse:read', 'core.warehouse:update']),
      list(),
      {
        request: change(7),
        result: {
          errors: [
            new GraphQLError('Conflict', {
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            }),
          ],
        },
      },
      list('Dispatch', {}, 8),
      { request: change(8), result: { data: { coreUpdateWarehouse: { id: row.id, version: 9 } } } },
      list('Packing', {}, 9),
    ],
    { hold: held.link },
  );
  const edit = () => screen.getByRole('button', { name: 'Edit, WH-8' });
  const submit = async () => {
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Packing');
    await user.click(screen.getByRole('button', { name: 'Save warehouse' }));
  };
  await user.click(await screen.findByRole('button', { name: 'Edit, WH-8' }));
  await submit();
  const summary = await screen.findByRole('group', { name: 'Could not save the warehouse' });
  await waitFor(() => expect(document.activeElement).toBe(summary));
  expect(summary.textContent).toContain('Cancel and reopen');
  expect(screen.getByDisplayValue('Packing')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  try {
    await screen.findByRole('cell', { name: 'Receiving' });
    expect(edit().hasAttribute('disabled')).toBe(true);
  } finally {
    held.release();
  }
  await screen.findByRole('cell', { name: 'Dispatch' });
  await user.click(edit());
  expect(await screen.findByDisplayValue('Dispatch')).toBeTruthy();
  await submit();
  await screen.findByRole('cell', { name: 'Packing' });
});
