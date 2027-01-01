// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { MockedProvider } from '@apollo/client/testing/react';
import { coreLinks } from '@northmes/core-contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { ShellProvider } from '@northmes/web-sdk';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreCreateRoutingOperation } from '../../../src/modules/core/components/article-routing/create-operation.graphql.ts';
import { CoreOperationTools } from '../../../src/modules/core/operation-tools.graphql.ts';
import { CoreRoutingEquipment } from '../../../src/modules/core/routing-equipment.graphql.ts';
import { CoreRoutingOperations } from '../../../src/modules/core/routing-operations.graphql.ts';
import { CoreRoutings } from '../../../src/modules/core/routings.graphql.ts';
import { CoreUpdateRoutingOperation } from '../../../src/modules/core/screens/edit-routing-operation/update-routing-operation.graphql.ts';
import { OperationToolDialog } from '../../../src/modules/core/screens/routing/operation-tool-dialog.tsx';
import { CoreRemoveOperationTool } from '../../../src/modules/core/screens/routing/remove-operation-tool.graphql.ts';
import { CoreUpdateOperationTool } from '../../../src/modules/core/screens/routing/update-operation-tool.graphql.ts';
import { CoreTools } from '../../../src/modules/core/tools.graphql.ts';
import { PlantFormatsPending } from '../../../src/ui/lib/plant-formats-pending.ts';
// Load the lazy module before the first assertion's timeout starts on a cold build.
import '../../../src/modules/core/screens.ts';
import { viewerQuery } from './access-fixtures.ts';
import { article, articleQuery, holdRequests, plant, renderCoreAt, spoken } from './core-app.tsx';

afterEach(cleanup);

/** The text of each cell of a table's own body rows. */
function bodyRows(table: HTMLElement): string[][] {
  return Array.from(table.querySelectorAll(':scope > tbody > tr')).map((row) =>
    Array.from(row.querySelectorAll(':scope > td')).map((cell) => cell.textContent ?? ''),
  );
}

/** An href with a search. */
function withSearch(href: string, search: Record<string, string>): string {
  return `${href}?${new URLSearchParams(search).toString()}`;
}

const routings = coreLinks.routings({ plant }).href;
const bracket = coreLinks.routings.routing({ plant, articleNumber: '20-1001' }).href;

describe('#68 persisted plant routings', () => {
  const pageInfo = { hasNextPage: false, endCursor: null };
  const articleId = 'board';
  const row = { articleNumber: 'BOARD', articleName: 'Board', articleId, operationCount: 1 };
  const register = {
    request: { query: CoreRoutings, variables: { articleNumber: 'BOARD' } },
    result: { data: { coreRoutings: { edges: [{ node: row }], pageInfo } } },
  };
  const operations = {
    request: { query: CoreRoutingOperations, variables: { articleId } },
    result: {
      data: {
        coreRoutingOperations: {
          edges: [
            {
              node: {
                id: 'saw',
                version: 7,
                operationNumber: 10,
                name: 'Saw',
                cycleTime: 30,
                cycleTimeEntry: { value: 2, unit: 'PIECES_PER_MINUTE' },
                retoolTimeEntry: { value: 1, unit: 'HOUR' },
                fixedTimeEntry: null,
                leadTimeEntry: null,
                piecesPerCycle: '3',
                cyclesPerPiece: '1',
                oeeTargetRatio: null,
                sendAheadQuantity: '2',
              },
            },
          ],
          pageInfo,
        },
      },
    },
  };
  const equipment = { query: CoreRoutingEquipment, variables: { articleId } };
  const tools = {
    request: { query: CoreOperationTools, variables: { articleId } },
    result: { data: { coreOperationTools: { edges: [], pageInfo } } },
  };
  const board = coreLinks.routings.routing({ plant, articleNumber: 'BOARD' }).href;
  const die = {
    id: 'link',
    version: 2,
    toolId: 'tool',
    code: 'T8',
    name: 'Die',
    operationNumber: 10,
    articleNumber: 'BOARD',
    routingOperationId: 'saw',
    archived: false,
    piecesPerCycle: '123456789012.123456',
  };
  const manager = viewerQuery(
    ['core.tool:read', 'core.article:read', 'core.routing:read'],
    ['core.routing:manage'],
  );
  const noMachines = {
    request: equipment,
    result: { data: { coreRoutingEquipment: { edges: [], pageInfo } } },
  };
  const assigned = {
    request: tools.request,
    result: { data: { coreOperationTools: { edges: [{ node: die }], pageInfo } } },
  };
  it('waits for the initial format and keeps the meaning of 1,234 after reconnect', async () => {
    let saved = '';
    const mocks = [
      {
        request: {
          query: CoreUpdateOperationTool,
          variables: { input: { id: 'link', expectedVersion: 2, piecesPerCycle: '1234' } },
        },
        result: { data: { coreUpdateOperationTool: { id: 'link', version: 3 } } },
      },
    ];
    const editor = (pending: boolean, numberFormat: 'commaPoint' | 'spaceComma') => (
      <MockedProvider mocks={mocks}>
        <ShellProvider
          value={{ plant, presentation: { numberFormat, dateFormat: 'iso', hourCycle: 'h23' } }}
        >
          <PlantFormatsPending.Provider value={pending}>
            <OperationToolDialog
              action="Edit"
              link={{ ...die, __typename: 'OperationTool' }}
              refresh={async (message) => {
                saved = message;
              }}
            />
          </PlantFormatsPending.Provider>
        </ShellProvider>
      </MockedProvider>
    );
    const { rerender } = render(editor(true, 'spaceComma'));
    const edit = screen.getByRole('button', { name: 'Edit T8' });
    await userEvent.click(edit);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(editor(false, 'commaPoint'));
    await userEvent.click(edit);
    const field = await screen.findByRole('textbox', { name: 'Pieces per cycle' });
    await userEvent.clear(field);
    await userEvent.type(field, '1,234');
    rerender(editor(false, 'spaceComma'));
    await userEvent.click(screen.getByRole('button', { name: 'Save assignment' }));
    await waitFor(() => expect(saved).toBe('Tool assignment saved.'));
  });
  it('E06-S06 announces the same invalid override on each submission and keeps the error visible', async () => {
    renderCoreAt(board, [register, operations, noMachines, assigned, manager], {
      routingsSource: null,
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit T8' }));
    const dialog = within(await screen.findByRole('dialog'));
    const count = dialog.getByLabelText('Pieces per cycle');
    await userEvent.clear(count);
    await userEvent.type(count, '0');
    const save = dialog.getByRole('button', { name: 'Save assignment' });
    await userEvent.click(save);
    const error = dialog.getByText(/Enter a positive count/);
    await waitFor(() => expect(spoken()).toBe(error.textContent));
    await userEvent.click(save);
    await waitFor(() => expect(spoken()).toBe(''));
    await waitFor(() => expect(spoken()).toBe(error.textContent));
    expect(dialog.queryByRole('alert')).toBeNull();
  });
  it('E06-S06 returns focus to Add tool when removal replaces the last assignment', async () => {
    renderCoreAt(
      board,
      [
        register,
        operations,
        noMachines,
        assigned,
        manager,
        {
          request: {
            query: CoreRemoveOperationTool,
            variables: { input: { id: 'link', expectedVersion: 2 } },
          },
          result: { data: { coreRemoveOperationTool: { id: 'link', version: 3 } } },
        },
        register,
        operations,
        noMachines,
        tools,
      ],
      { routingsSource: null },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Remove T8' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove assignment' }));
    await screen.findByText('No tools assigned at this plant.');
    await waitFor(() => expect(spoken()).toBe('Tool assignment removed.'));
    expect(
      document.activeElement === screen.getByRole('button', { name: 'Add tool to operation 10' }),
    ).toBe(true);
  });
  it('E06-S06 lists both assignment pages and offers only unassigned tools across picker pages', async () => {
    const first = { ...die, id: 'first', toolId: 'earlier', code: 'T1' };
    const assignments = (node: typeof die, after?: string) => ({
      request: { query: CoreOperationTools, variables: { articleId, after } },
      result: {
        data: {
          coreOperationTools: {
            edges: [{ node }],
            pageInfo: after ? pageInfo : { hasNextPage: true, endCursor: 'assignments' },
          },
        },
      },
    });
    const choices = (assigned: typeof die, code: string, after?: string) => {
      const tool = {
        name: 'Die',
        scope: 'plant',
        version: 1,
        archivedAt: null,
        updatedAt: '2026-01-01T00:00:00Z',
      };
      return {
        request: { query: CoreTools, variables: { includeArchived: false, after } },
        result: {
          data: {
            coreTools: {
              totalCount: 4,
              edges: [
                { node: { ...tool, id: assigned.toolId, code: assigned.code } },
                { node: { ...tool, id: code, code } },
              ],
              pageInfo: after ? pageInfo : { hasNextPage: true, endCursor: 'choices' },
            },
          },
        },
      };
    };
    renderCoreAt(
      board,
      [
        register,
        operations,
        { request: equipment, result: { data: { coreRoutingEquipment: { edges: [], pageInfo } } } },
        viewerQuery(
          ['core.tool:read', 'core.article:read', 'core.routing:read'],
          ['core.routing:manage'],
        ),
        assignments(first),
        assignments(die, 'assignments'),
        choices(first, 'T2'),
        choices(die, 'T9', 'choices'),
      ],
      { routingsSource: null },
    );
    await screen.findByRole('link', { name: 'T8 Die' });
    expect(screen.getByRole('link', { name: 'T1 Die' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Add tool to operation 10' }));
    const picker = await screen.findByRole('combobox', { name: 'Tool' });
    expect(
      within(picker)
        .getAllByRole('option', { name: /Die/ })
        .map((row) => row.textContent),
    ).toEqual(['T2, Die', 'T9, Die']);
    await waitFor(() => expect(spoken()).toBe('Loading tools…'));
    await waitFor(() => expect(spoken()).toBe('Tools loaded.'));
  });
  it.each([
    [
      '987 654 321 098,654321',
      'spaceComma',
      '123\u00a0456\u00a0789\u00a0012,123456',
      '987 654 321 098,654321',
    ],
    [
      '987654321098.654321',
      'spaceComma',
      '123\u00a0456\u00a0789\u00a0012,123456',
      '987 654 321 098,654321',
    ],
    ['987,654,321,098.654321', 'commaPoint', '123,456,789,012.123456', '987,654,321,098.654321'],
    ['987.654.321.098,654321', 'pointComma', '123.456.789.012,123456', '987.654.321.098,654321'],
  ] as const)(
    'E06-S06 edits an exact six-place tool override using %s',
    async (entry, numberFormat, initial, saved) => {
      const snapshot = (piecesPerCycle: string) => [
        register,
        operations,
        { request: equipment, result: { data: { coreRoutingEquipment: { edges: [], pageInfo } } } },
        {
          request: tools.request,
          result: {
            data: {
              coreOperationTools: { edges: [{ node: { ...die, piecesPerCycle } }], pageInfo },
            },
          },
        },
      ];
      renderCoreAt(
        board,
        [
          ...snapshot(die.piecesPerCycle),
          viewerQuery(
            ['core.tool:read', 'core.article:read', 'core.routing:read'],
            ['core.routing:manage'],
          ),
          {
            request: {
              query: CoreUpdateOperationTool,
              variables: {
                input: { id: 'link', expectedVersion: 2, piecesPerCycle: '987654321098.654321' },
              },
            },
            result: { data: { coreUpdateOperationTool: { id: 'link', version: 3 } } },
          },
          ...snapshot('987654321098.654321'),
        ],
        {
          routingsSource: null,
          presentation: { numberFormat, dateFormat: 'iso', hourCycle: 'h23' },
        },
      );
      await userEvent.click(await screen.findByRole('button', { name: 'Edit T8' }));
      const count = await screen.findByRole('textbox', { name: 'Pieces per cycle' });
      expect((count as HTMLInputElement).value).toBe(initial);
      await userEvent.clear(count);
      await userEvent.type(count, entry);
      await userEvent.click(screen.getByRole('button', { name: 'Save assignment' }));
      await screen.findByText(`${saved} pieces per cycle`);
      await waitFor(() => expect(spoken()).toBe('Tool assignment saved.'));
    },
  );
  it.each([true, false])(
    'E06-S06 shows archived assignments and restricts changes to company managers: %s',
    async (manager) => {
      renderCoreAt(
        board,
        [
          register,
          operations,
          {
            request: equipment,
            result: { data: { coreRoutingEquipment: { edges: [], pageInfo } } },
          },
          {
            request: tools.request,
            result: {
              data: {
                coreOperationTools: {
                  edges: [
                    {
                      node: { ...die, archived: true },
                    },
                  ],
                  pageInfo,
                },
              },
            },
          },
          viewerQuery(
            ['core.tool:read', 'core.article:read', 'core.routing:read', 'core.routing:manage'],
            manager ? ['core.routing:manage'] : [],
          ),
        ],
        { routingsSource: null },
      );
      await screen.findByRole('link', { name: 'T8 Die' });
      expect(screen.getByText('123 456 789 012,123456 pieces per cycle')).toBeTruthy();
      expect(screen.getByText('Archived')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Edit T8' })).toBeNull();
      for (const name of ['Add tool to operation 10', 'Remove T8']) {
        if (manager) await screen.findByRole('button', { name });
        else expect(screen.queryByRole('button', { name })).toBeNull();
      }
    },
  );
  it('E06-S06 retries a failed viewer lookup without losing the routing', async () => {
    renderCoreAt(
      board,
      [
        register,
        operations,
        noMachines,
        assigned,
        { request: manager.request, error: new Error('offline') },
        manager,
      ],
      { routingsSource: null },
    );
    await screen.findByText('Could not load permissions.');
    expect(screen.getByText('Operation 10 Saw')).toBeTruthy();
    expect(screen.queryByText(/You need permission to read tools/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('button', { name: 'Edit T8' });
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Operation 10 Saw' }));
  });
  it.each([true, false])('#68 checks plant assignment permission, granted: %s', async (granted) => {
    renderCoreAt(
      board,
      [
        register,
        operations,
        tools,
        { request: equipment, result: { data: { coreRoutingEquipment: { edges: [], pageInfo } } } },
        viewerQuery([
          'core.routing:read',
          'core.equipment:read',
          ...(granted ? ['core.routing:assignEquipment'] : []),
        ]),
      ],
      { routingsSource: null },
    );
    await screen.findByText('No active machines assigned at this plant.');
    await screen.findByText('You need permission to read tools at this plant.');
    const action = { name: 'Assign machine to operation 10' };
    if (granted) await screen.findByRole('button', action);
    else expect(screen.queryByRole('button', action)).toBeNull();
  });
  it('E06-S06 RO1 requires an explicit switch from a preview to the live routing register', async () => {
    renderCoreAt(
      withSearch(routings, { preview: 'g1' }),
      [{ request: { query: CoreRoutings }, result: register.result }],
      { examples: false, routingsSource: null },
    );
    const open = await screen.findByRole('link', { name: 'Open live data' });
    expect(open.getAttribute('href')).toBe(routings);
    await userEvent.click(open);
    expect((await screen.findByRole('link', { name: 'BOARD' })).getAttribute('href')).toBe(board);
  });
  it('E06-S06 RO1 prevents assignments through a preview URL even when the article exists', async () => {
    renderCoreAt(
      withSearch(board, { preview: 'g1' }),
      [
        register,
        operations,
        noMachines,
        tools,
        viewerQuery(['core.routing:read', 'core.equipment:read', 'core.routing:assignEquipment']),
      ],
      { examples: false, routingsSource: null },
    );
    const open = await screen.findByRole('link', { name: 'Open live data' });
    const action = { name: 'Assign machine to operation 10' };
    expect(screen.queryByRole('button', action)).toBeNull();
    expect(open.getAttribute('href')).toBe(board);
    await userEvent.click(open);
    await screen.findByRole('button', action);
  });
  it('#68 keeps the G1 register and its routing links in explicit preview mode', async () => {
    renderCoreAt(withSearch(routings, { preview: 'g1' }), [], { routingsSource: null });
    const link = await screen.findByRole('link', { name: '20-1001' });
    expect(link.getAttribute('href')).toBe(withSearch(bracket, { preview: 'g1' }));
  });
  const edit = coreLinks.routings.routing.editOperation({
    plant,
    articleNumber: 'BOARD',
    sequence: '10',
  }).href;
  it('#68 shows the saved operation rate in the plant number format', async () => {
    const node = operations.result.data.coreRoutingOperations.edges[0]?.node;
    renderCoreAt(
      board,
      [
        manager,
        register,
        {
          request: operations.request,
          result: {
            data: {
              coreRoutingOperations: {
                edges: [
                  {
                    node: {
                      ...node,
                      cycleTime: 150,
                      cycleTimeEntry: { value: 2.5, unit: 'MINUTE' },
                      piecesPerCycle: '123456789012.123456',
                    },
                  },
                ],
                pageInfo,
              },
            },
          },
        },
        noMachines,
        tools,
      ],
      {
        examples: false,
        routingsSource: null,
        presentation: { numberFormat: 'pointComma', dateFormat: 'iso', hourCycle: 'h23' },
      },
    );
    await screen.findByRole('heading', { name: 'Operation 10 Saw' });
    expect(screen.getByText('150 s (entered as 2,5 min)')).toBeTruthy();
    expect(screen.getByText('123.456.789.012,123456')).toBeTruthy();
  });
  it('#68 requires an explicit switch before an unknown preview can edit a real operation', async () => {
    renderCoreAt(withSearch(edit, { preview: 'unknown' }), [], {
      examples: true,
      routingsSource: null,
    });
    expect((await screen.findByRole('link', { name: 'Open live data' })).getAttribute('href')).toBe(
      edit,
    );
    expect(screen.queryByRole('button', { name: 'Save operation' })).toBeNull();
  });
  it('#68 omits the saved OEE target on a name edit even when the displayed percentage rounds it', async () => {
    const node = operations.result.data.coreRoutingOperations.edges[0]?.node;
    const sent: unknown[] = [];
    renderCoreAt(
      edit,
      [
        register,
        manager,
        {
          request: operations.request,
          result: {
            data: {
              coreRoutingOperations: {
                edges: [{ node: { ...node, oeeTargetRatio: 0.8765432104 } }],
                pageInfo,
              },
            },
          },
        },
        {
          request: {
            query: CoreUpdateRoutingOperation,
            variables: ({ input }: { input: unknown }) => {
              sent.push(input);
              return true;
            },
          },
          result: { data: { coreUpdateRoutingOperation: { id: 'saw', version: 8 } } },
        },
        register,
        operations,
        noMachines,
        tools,
      ],
      { examples: false, routingsSource: null },
    );
    await userEvent.type(await screen.findByLabelText('Operation name'), ' cut');
    await userEvent.click(screen.getByRole('button', { name: 'Save operation' }));
    await screen.findByRole('link', { name: 'Edit operation 10' });
    expect(sent[0]).toMatchObject({ name: 'Saw cut', expectedVersion: 7 });
    expect(sent[0]).not.toHaveProperty('oeeTargetRatio');
    expect(sent[0]).not.toHaveProperty('clearOeeTarget');
  });
  it.each([false, true])(
    '#68 a late save leaves the next operation draft open (return to original path: %s)',
    async (returnToFirst) => {
      const second = coreLinks.routings.routing.editOperation({
        plant,
        articleNumber: 'BOARD',
        sequence: '20',
      }).href;
      const saw = operations.result.data.coreRoutingOperations.edges[0]?.node;
      const both = {
        request: operations.request,
        result: {
          data: {
            coreRoutingOperations: {
              edges: [
                { node: saw },
                { node: { ...saw, id: 'mill', name: 'Mill', operationNumber: 20 } },
              ],
              pageInfo,
            },
          },
        },
      };
      const held = holdRequests((op) => op.operationName === 'CoreUpdateRoutingOperation');
      const response = Promise.withResolvers<void>();
      const router = renderCoreAt(
        edit,
        [
          register,
          both,
          manager,
          {
            request: { query: CoreUpdateRoutingOperation, variables: () => true },
            result: () => {
              response.resolve();
              return { data: { coreUpdateRoutingOperation: { id: 'saw', version: 8 } } };
            },
          },
        ],
        { examples: false, routingsSource: null, hold: held.link },
      );
      await userEvent.type(await screen.findByLabelText('Operation name'), ' cut');
      await userEvent.click(screen.getByRole('button', { name: 'Save operation' }));
      await screen.findByRole('button', { name: 'Save operation', busy: true });
      await act(async () => {
        router.history.push(second);
      });
      await userEvent.click(await screen.findByRole('button', { name: 'Leave page' }));
      await screen.findByDisplayValue('Mill');
      if (returnToFirst) {
        await act(() => router.navigate({ to: edit }));
        await screen.findByDisplayValue('Saw');
      }
      await userEvent.type(screen.getByLabelText('Operation name'), ' draft');
      await act(async () => {
        held.release();
        await response.promise;
      });
      expect(router.history.location.pathname).toBe(returnToFirst ? edit : second);
      expect(screen.getByDisplayValue(returnToFirst ? 'Saw draft' : 'Mill draft')).toBeTruthy();
    },
  );
  it('#68 sends the entered rate and original version and keeps a conflicting draft until reload', async () => {
    const saved = operations.result.data.coreRoutingOperations.edges[0]?.node;
    renderCoreAt(
      edit,
      [
        register,
        operations,
        manager,
        {
          request: {
            query: CoreUpdateRoutingOperation,
            variables: {
              input: {
                id: 'saw',
                expectedVersion: 7,
                name: 'Saw',
                cycleTime: { value: 1234.5, unit: 'PIECES_PER_MINUTE' },
                retoolTime: { value: 1, unit: 'HOUR' },
                piecesPerCycle: '3',
                cyclesPerPiece: '1',
                sendAheadQuantity: '2',
                oeeTargetRatio: '0.875',
              },
            },
          },
          result: {
            errors: [{ message: 'Changed', extensions: { errorCode: 'core.version_conflict' } }],
          },
        },
        { request: operations.request, error: new Error('Offline') },
        {
          request: operations.request,
          result: {
            data: {
              coreRoutingOperations: {
                edges: [{ node: { ...saved, version: 8, name: 'Other edit' } }],
                pageInfo,
              },
            },
          },
        },
      ],
      {
        examples: false,
        routingsSource: null,
        presentation: { numberFormat: 'pointComma', dateFormat: 'iso', hourCycle: 'h23' },
      },
    );
    const rate = (await screen.findByLabelText('Cycle time or rate')) as HTMLInputElement;
    await userEvent.clear(rate);
    await userEvent.type(rate, '1.234,5');
    await userEvent.type(screen.getByLabelText(/OEE target/), '87,5');
    await userEvent.click(screen.getByRole('link', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Stay on page' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save operation' }));
    const reload = await screen.findByRole('button', { name: 'Reload operation' });
    expect(rate.value).toBe('1.234,5');
    await userEvent.click(reload);
    await screen.findByText('Could not reload the operation. Your entries are kept. Try again.');
    expect((screen.getByLabelText('Cycle time or rate') as HTMLInputElement).value).toBe('1.234,5');
    await userEvent.click(screen.getByRole('button', { name: 'Reload operation' }));
    await screen.findByDisplayValue('Other edit');
    expect(screen.queryByText('Changes not saved')).toBeNull();
  });
  it('#68 opens a shared operation with the entered rate and unit for a company manager', async () => {
    renderCoreAt(board, [manager, register, operations, noMachines, tools, register, operations], {
      examples: false,
      routingsSource: null,
    });
    const link = await screen.findByRole('link', { name: 'Edit operation 10' });
    expect(link.getAttribute('href')).toBe(edit);
    await userEvent.click(link);
    expect(((await screen.findByLabelText('Cycle time or rate')) as HTMLInputElement).value).toBe(
      '2',
    );
    expect((screen.getByLabelText('Cycle unit') as HTMLSelectElement).value).toBe(
      'PIECES_PER_MINUTE',
    );
  });
  it('#68 keeps the direct edit link read-only with only plant management access', async () => {
    renderCoreAt(
      edit,
      [
        register,
        operations,
        viewerQuery(['core.article:read', 'core.routing:read', 'core.routing:manage'], []),
      ],
      { examples: false, routingsSource: null },
    );
    await screen.findByText('Ask your company admin for permission to manage shared routings.');
    expect(screen.queryByRole('button', { name: 'Save operation' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Back to the routing' }).getAttribute('href')).toBe(
      board,
    );
  });
  it('#68 requires article and routing access even on a direct link', async () => {
    renderCoreAt(
      board,
      [
        {
          request: register.request,
          result: { errors: [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }] },
        },
      ],
      { routingsSource: null },
    );
    await screen.findByText('Ask your plant admin for permission to read articles and routings.');
    expect(screen.queryByText('This article has no routing')).toBeNull();
  });
  it('#68 shows the article count without requesting operations or equipment', async () => {
    const item = article('BOARD', 'Board');
    renderCoreAt(
      coreLinks.articles.article({ plant, articleId: item.id }).href,
      [articleQuery(item), viewerQuery(['core.article:read', 'core.routing:read']), register],
      { routingsSource: null },
    );
    const section = await screen.findByRole('region', { name: 'Routing' });
    await within(section).findByText('1 operation.');
    expect(within(section).getByRole('link').getAttribute('href')).toBe(board);
    expect(within(section).queryByRole('button', { name: 'Add operation' })).toBeNull();
  });
  it('#68 keeps an archived article read-only even for a company routing manager', async () => {
    const item = article('BOARD', 'Board', 2, '2026-01-02T10:00:00Z');
    renderCoreAt(
      coreLinks.articles.article({ plant, articleId: item.id }).href,
      [
        articleQuery(item),
        viewerQuery(['core.article:read', 'core.routing:read'], ['core.routing:manage']),
        { request: register.request, result: { data: { coreRoutings: { edges: [], pageInfo } } } },
      ],
      { routingsSource: null },
    );
    const section = await screen.findByRole('region', { name: 'Routing' });
    await within(section).findByText(/No routing is available/);
    expect(within(section).queryByRole('button', { name: 'Add operation' })).toBeNull();
  });
  it('#68 names the selected unit and retries only the submitted rate after a lost response', async () => {
    const item = article('BOARD', 'Board');
    const sent: unknown[] = [];
    const request = {
      query: CoreCreateRoutingOperation,
      variables: ({ input }: { input: unknown }) => {
        sent.push(input);
        return true;
      },
    };
    renderCoreAt(
      coreLinks.articles.article({ plant, articleId: item.id }).href,
      [
        articleQuery(item),
        viewerQuery(['core.article:read', 'core.routing:read'], ['core.routing:manage']),
        { request: register.request, result: { data: { coreRoutings: { edges: [], pageInfo } } } },
        { request, error: new Error('Failed to fetch') },
        register,
        { request, result: { errors: [{ message: 'Operation id or number already in use.' }] } },
        { request, result: { data: { coreCreateRoutingOperation: { id: 'saw', version: 1 } } } },
        register,
      ],
      { routingsSource: null },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Add operation' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Operation name'), 'Saw');
    const rate = dialog.getByRole('textbox', { name: /Seconds per cycle/ });
    await userEvent.selectOptions(dialog.getByLabelText('Cycle unit'), 'PIECES_PER_HOUR');
    expect(dialog.getByRole('textbox', { name: /Pieces per hour/ })).toBe(rate);
    await userEvent.type(rate, '12 34,5');
    const save = dialog.getByRole('button', { name: 'Save operation' });
    await userEvent.click(save);
    await dialog.findByText(/1 234,5/);
    await waitFor(() => expect(spoken()).toContain('1 234,5'));
    await userEvent.click(save);
    await waitFor(() => expect(spoken()).toContain('1 234,5'));
    expect(sent).toHaveLength(0);
    await userEvent.clear(rate);
    await userEvent.type(rate, '1 234,5');
    await userEvent.click(save);
    await dialog.findByText(/Could not confirm/);
    await screen.findByText('1 operation.');
    await waitFor(() => expect(spoken()).toContain('Could not confirm'));
    expect(sent[0]).toMatchObject({ cycleTime: { value: 1234.5, unit: 'PIECES_PER_HOUR' } });
    expect(rate.hasAttribute('disabled')).toBe(true);
    await userEvent.click(save);
    await dialog.findByText(/number already in use/);
    expect(sent).toEqual([sent[0], sent[0]]);
    const number = dialog.getByLabelText('Operation number');
    expect(number.hasAttribute('disabled')).toBe(false);
    await userEvent.clear(number);
    await userEvent.type(number, '20');
    await userEvent.click(save);
    await waitFor(() => expect(spoken()).toBe('Operation 20 saved.'));
    expect(sent[2]).toMatchObject({
      operationNumber: 20,
      cycleTime: { value: 1234.5, unit: 'PIECES_PER_HOUR' },
    });
  });
  it.each([
    { create: true, manage: false },
    { create: false, manage: false },
    { create: false, manage: true },
  ])(
    '#68 offers article setup on an empty plant (create: $create, company manage: $manage)',
    async ({ create, manage }) => {
      renderCoreAt(
        routings,
        [
          {
            request: { query: CoreRoutings },
            result: { data: { coreRoutings: { edges: [], pageInfo } } },
          },
          viewerQuery(
            [
              'core.article:read',
              'core.routing:read',
              ...(create ? ['core.routing:manage'] : []),
              ...(create ? ['core.article:create'] : []),
            ],
            manage ? ['core.routing:manage'] : [],
          ),
        ],
        { routingsSource: null },
      );
      await screen.findByRole('heading', { name: 'No routings yet' });
      expect(screen.queryByText('Bracket L')).toBeNull();
      expect(
        (await screen.findByRole('link', { name: 'Open articles' })).getAttribute('href'),
      ).toBe(coreLinks.articles({ plant }).href);
      const newArticle = screen.queryByRole('link', { name: 'New article' });
      if (create)
        expect(newArticle?.getAttribute('href')).toBe(coreLinks.articles.new({ plant }).href);
      else expect(newArticle).toBeNull();
      if (manage) expect(screen.getByText(/choose Add operation/)).toBeTruthy();
      else {
        expect(screen.queryByText(/Add operation/)).toBeNull();
        expect(screen.getByText(/Ask a company routing manager/)).toBeTruthy();
      }
    },
  );
  it('#68 retries permission lookup during first routing setup', async () => {
    const creator = viewerQuery(['core.article:create'], ['core.routing:manage']);
    renderCoreAt(
      routings,
      [
        {
          request: { query: CoreRoutings },
          result: { data: { coreRoutings: { edges: [], pageInfo } } },
        },
        { request: creator.request, error: new Error('offline') },
        creator,
      ],
      { routingsSource: null },
    );
    await screen.findByText('Could not load permissions.');
    screen.getByRole('link', { name: 'Open articles' });
    expect(screen.queryByText(/Ask a company routing manager/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByRole('link', { name: 'New article' });
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Open articles' }));
    screen.getByText(/choose Add operation/);
  });
  it('#68 lets the planner return when the remaining routings disappear between pages', async () => {
    const first = {
      request: { query: CoreRoutings },
      result: {
        data: {
          coreRoutings: {
            edges: [{ node: row }],
            pageInfo: { hasNextPage: true, endCursor: 'next' },
          },
        },
      },
    };
    renderCoreAt(
      routings,
      [
        first,
        {
          request: { query: CoreRoutings, variables: { after: 'next' } },
          result: { data: { coreRoutings: { edges: [], pageInfo } } },
        },
        { request: first.request, result: register.result },
      ],
      { routingsSource: null },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    await screen.findByText(/0 routings on this page/);
    await waitFor(() => expect(spoken()).toBe('Page 2. 0 routings.'));
    expect(screen.queryByText('No routings yet')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    await screen.findByRole('link', { name: 'BOARD' });
    await waitFor(() => expect(spoken()).toBe('Page 1. 1 routing.'));
  });
  it('#68 follows separate operation and machine cursors to a zero override on the second operation', async () => {
    const saw = operations.result.data.coreRoutingOperations.edges[0]?.node;
    if (!saw) throw new Error('Missing saw operation');
    const machine = {
      id: 'local',
      routingOperationId: 'saw',
      machineCode: 'S1',
      machineName: 'Saw 1',
      isDefault: true,
      cycleTime: null,
      cycleTimeEntry: null,
      retoolTimeEntry: { value: 0, unit: 'SECOND' },
      piecesPerCycle: null,
      cyclesPerPiece: '2',
    };
    renderCoreAt(
      routings,
      [
        {
          request: { query: CoreRoutings },
          result: {
            data: {
              coreRoutings: {
                edges: [{ node: { ...row, articleNumber: 'AXLE', articleName: 'Axle' } }],
                pageInfo: { hasNextPage: true, endCursor: 'next' },
              },
            },
          },
        },
        { request: { query: CoreRoutings, variables: { after: 'next' } }, result: register.result },
        register,
        {
          request: operations.request,
          result: {
            data: {
              coreRoutingOperations: {
                edges: [
                  {
                    node: {
                      ...saw,
                      id: 'prep',
                      operationNumber: 5,
                      name: 'Prepare',
                      cycleTime: 15,
                      cycleTimeEntry: { value: 15, unit: 'SECOND' },
                    },
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: 'more-operations' },
              },
            },
          },
        },
        {
          request: {
            query: CoreRoutingOperations,
            variables: { articleId, after: 'more-operations' },
          },
          result: operations.result,
        },
        tools,
        viewerQuery([
          'core.routing:read',
          'core.article:read',
          'core.tool:read',
          'core.equipment:read',
        ]),
        {
          request: equipment,
          result: {
            data: {
              coreRoutingEquipment: {
                edges: [
                  {
                    node: {
                      ...machine,
                      id: 'first',
                      routingOperationId: 'prep',
                      machineCode: 'P1',
                      machineName: 'Press',
                    },
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: 'more-machines' },
              },
            },
          },
        },
        {
          request: {
            query: CoreRoutingEquipment,
            variables: { articleId, after: 'more-machines' },
          },
          result: {
            data: {
              coreRoutingEquipment: {
                edges: [{ node: machine }],
                pageInfo,
              },
            },
          },
        },
      ],
      { routingsSource: null },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    await userEvent.click(await screen.findByRole('link', { name: 'BOARD' }));
    await screen.findByRole('heading', { name: 'Operation 10 Saw' });
    expect(screen.getByText('30 s (entered as 2 pcs/min)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Operation 5 Prepare' })).toBeTruthy();
    expect(screen.getByText('P1 Press')).toBeTruthy();
    expect(screen.getAllByText('Not set')).toHaveLength(6);
    const table = screen.getByText('S1 Saw 1').closest('table');
    if (!table) throw new Error('Missing saw assignment table');
    expect(bodyRows(table)).toEqual([
      ['S1 Saw 1', 'Yes', 'Inherited: 30 s (entered as 2 pcs/min)', '0 s', 'Inherited: 3', '2'],
    ]);
    expect(screen.queryByText(/ERP/)).toBeNull();
  });
  it('#68 keeps the operation visible when the plant denies machine access', async () => {
    renderCoreAt(
      board,
      [
        register,
        operations,
        viewerQuery(['core.routing:read', 'core.article:read']),
        {
          request: tools.request,
          result: { errors: [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }] },
        },
        {
          request: equipment,
          result: { errors: [{ message: 'Forbidden', extensions: { code: 'FORBIDDEN' } }] },
        },
      ],
      { routingsSource: null },
    );
    await screen.findByRole('heading', { name: 'Operation 10 Saw' });
    expect(screen.getByText('You need permission to read machines at this plant.')).toBeTruthy();
    expect(screen.getByText('You need permission to read tools at this plant.')).toBeTruthy();
    expect(screen.queryByText(/No active machines/)).toBeNull();
  });
});

describe('the routings register (design #729)', () => {
  it('#729 lists the routing of each article with its operations, version and kept operations', async () => {
    renderCoreAt(routings, []);
    const table = await screen.findByRole('table', { name: 'Routings' });

    expect(bodyRows(table)).toEqual([
      ['20-1001Bracket L', '2', '3', '1 operation'],
      ['20-1002Housing P', '1', '1', 'None'],
      ['20-1003Gear blank 32', '2', '2', 'None'],
      ['20-1004Hub 12', '2', '1', 'None'],
      ['20-1005Shaft 8', '1', '1', 'None'],
    ]);
    expect(within(table).getByRole('link', { name: '20-1001' }).getAttribute('href')).toBe(bracket);
  });
});

describe("an article's routing (design #729, RO1 to RO8)", () => {
  it('#729 RO1 lists the operations with every rate field, inherited values and the source of each', async () => {
    renderCoreAt(bracket, []);
    await screen.findByRole('heading', { level: 1, name: 'Bracket L' });

    expect(
      screen.getByText(
        'Active routing, ERP routing version 3, imported Mon 2 Nov 06:40. One active routing per article.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Show stock' }).getAttribute('href')).toBe(
      planningLinks.stock.article({ plant, articleId: '20-1001' }).href,
    );
    const operations = screen.getByRole('table', {
      name: 'Operations of Bracket L in routing sequence',
    });
    expect(bodyRows(operations).map((row) => row.slice(0, 12))).toEqual([
      [
        '10',
        'Turn',
        '30 sentered as 120 pcs/h',
        '30 min',
        '0',
        '85 %',
        '1',
        '1',
        'None',
        'None',
        'CNC 1, default2 allowed',
        'From the ERP',
      ],
      [
        '20',
        'Mill',
        '60 s',
        '0',
        '0',
        '80 %',
        '1',
        '1',
        '1 h',
        'None',
        'CNC 2, default2 allowed',
        'Kept in NorthMES',
      ],
    ]);
    expect(
      within(operations)
        .getAllByRole('link', { name: /^Edit operation/ })[1]
        ?.getAttribute('href'),
    ).toBe(
      coreLinks.routings.routing.editOperation({ plant, articleNumber: '20-1001', sequence: '20' })
        .href,
    );
  });

  it("#729 RO1 shows operation 20's machines with their overrides, its tool and why it is kept in NorthMES", async () => {
    renderCoreAt(bracket, []);
    const section = await screen.findByRole('region', { name: 'Operation 20 Mill' });

    expect(section.textContent).toContain(
      'Kept in NorthMES since Wed 28 Oct 14:05, by Alex Lund. The import leaves this operation unchanged.',
    );
    expect(section.textContent).toContain(
      "Lead time changed from the ERP's 30 min to 1 h. Reason: Parts are deburred by hand between turning and milling.",
    );
    const machines = within(section).getByRole('table', {
      name: 'Allowed machines of operation 20',
    });
    expect(bodyRows(machines)).toEqual([
      ['CNC 2CNC2', 'Default', '60 s', '1', '1', '0', 'From the ERP'],
      ['Mill 1MILL1', '', '45 s', '1', '1', '0', 'Set in NorthMES'],
    ]);
    expect(
      within(section).getByRole('region', {
        name: 'Allowed machines of operation 20, scrolls sideways',
      }),
    ).toBeTruthy();
    expect(section.textContent).toContain(
      'Changes to routings wait for the routing API; these pages read the fixture G1.',
    );
    const tools = within(section).getByRole('table', { name: 'Tools of operation 20' });
    expect(bodyRows(tools)).toEqual([['T-311', 'Fixture BR-L 2-up', '2', 'From the ERP']]);
    expect(section.textContent).toContain('Operation 20 consumes no material.');
  });

  it('#729 RO1 computes the planned duration with the source of each input, and again for another machine and tool', async () => {
    renderCoreAt(bracket, []);
    const section = await screen.findByRole('region', { name: 'Operation 20 Mill' });
    const panel = within(section).getByRole('group', { name: 'Planned duration of operation 20' });

    expect(panel.textContent).toContain('run = ceil(600 × 1 ÷ 1) × 60 ÷ 1 = 36000 s');
    expect(within(panel).getByText('Planned time').nextElementSibling?.textContent).toBe('10 h');
    const others = within(panel).getByRole('table', { name: 'Planned time on the other choices' });
    expect(bodyRows(others)).toEqual([
      ['CNC 2 with T-311', '300', '5 h'],
      ['Mill 1', '600', '7 h 30 min'],
      ['Mill 1 with T-311', '300', '3 h 45 min'],
    ]);

    await userEvent.selectOptions(
      within(panel).getByRole('combobox', { name: 'Machine' }),
      'MILL1',
    );
    await userEvent.selectOptions(within(panel).getByRole('combobox', { name: 'Tool' }), 'T-311');
    expect(within(panel).getByText('Planned time').nextElementSibling?.textContent).toBe(
      '3 h 45 min',
    );
    expect(within(panel).getByText('Pieces per cycle').parentElement?.textContent).toContain(
      'Tool',
    );
  });

  it("#729 another plant than the fixture's has none of its routings, so neither the register nor a routing page shows Plant A's", async () => {
    renderCoreAt(coreLinks.routings({ plant: 'plant-b' }).href, []);
    await screen.findByRole('heading', { level: 2, name: 'No routings yet' });

    cleanup();
    renderCoreAt(
      coreLinks.routings.routing({ plant: 'plant-b', articleNumber: '20-1001' }).href,
      [],
    );
    await screen.findByRole('heading', { level: 2, name: 'This article has no routing' });
  });

  it('#729 RO5 to RO8 show the loading, failed and no-access states, and an article without a routing', async () => {
    renderCoreAt(withSearch(bracket, { preview: 'loading' }), []);
    await screen.findByRole('heading', { level: 1, name: 'Routing' });
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();

    cleanup();
    renderCoreAt(withSearch(bracket, { preview: 'error' }), []);
    await screen.findByRole('heading', { level: 2, name: 'Could not load the routing' });

    cleanup();
    renderCoreAt(withSearch(bracket, { preview: 'forbidden' }), []);
    await screen.findByRole('heading', {
      level: 2,
      name: 'You need the permission to read routings at this plant',
    });

    cleanup();
    renderCoreAt(withSearch(bracket, { preview: 'empty' }), []);
    await screen.findByRole('heading', { level: 2, name: 'This article has no routing' });
  });
});

describe('the page states of the register and the edit form (design #729, RO5 to RO8)', () => {
  const operation20 = coreLinks.routings.routing.editOperation({
    plant,
    articleNumber: '20-1001',
    sequence: '20',
  }).href;

  it.each([
    ['empty', routings, 'No routings yet'],
    ['error', routings, 'Could not load routings'],
    ['forbidden', routings, 'You need the permission to read routings at this plant'],
    ['empty', operation20, 'This operation does not exist or you cannot see it'],
    ['error', operation20, 'Could not load the operation'],
    ['forbidden', operation20, 'You need the permission to change routings at this plant'],
  ])('#729 preview %s at %s shows "%s"', async (preview, href, title) => {
    renderCoreAt(withSearch(href, { preview }), []);
    await screen.findByRole('heading', { level: 2, name: title });
  });
});

describe('the edit form of a routing operation (design #729, RO4)', () => {
  it('#729 RO4 shows operation 20 with Keep NorthMES values on, the ERP lead time, its machines and the reason; Save waits for the API', async () => {
    renderCoreAt(
      coreLinks.routings.routing.editOperation({ plant, articleNumber: '20-1001', sequence: '20' })
        .href,
      [],
    );
    await screen.findByRole('heading', { level: 1, name: 'Edit operation 20 Mill' });

    expect(
      screen
        .getByRole('checkbox', { name: 'Keep NorthMES values for this operation' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect((screen.getByLabelText(/^Operation number/) as HTMLInputElement).readOnly).toBe(true);
    expect((screen.getByRole('textbox', { name: 'Lead time' }) as HTMLInputElement).value).toBe(
      '1',
    );
    expect(
      screen.getByText('Hours. The ERP sends 30 min. Waiting time before this operation, elapsed.'),
    ).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Name' }).getAttribute('inputmode')).toBeNull();
    const machines = screen.getByRole('table', { name: 'Allowed machines of operation 20' });
    expect(bodyRows(machines)).toEqual([
      ['CNC 2CNC2', 'Default', '', '', '', '', 'From the ERP'],
      ['Mill 1MILL1', '', '45 s', '', '', '', 'Added by Alex Lund'],
    ]);
    expect(bodyRows(screen.getByRole('table', { name: 'Tools of operation 20' }))).toEqual([
      ['T-311', 'Fixture BR-L 2-up', '2', 'From the ERP'],
    ]);
    expect(
      (screen.getByRole('textbox', { name: /^Reason for the change/ }) as HTMLTextAreaElement)
        .value,
    ).toBe('Parts are deburred by hand between turning and milling');
    expect(screen.getByRole('button', { name: 'Save operation' }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe(bracket);
  });

  it('#729 RO4 Keep NorthMES values off leaves the values to the import: the fields and the reason read only, and the reason says how to change them', async () => {
    renderCoreAt(
      coreLinks.routings.routing.editOperation({ plant, articleNumber: '20-1001', sequence: '20' })
        .href,
      [],
    );
    await screen.findByRole('heading', { level: 1, name: 'Edit operation 20 Mill' });
    const leadTime = screen.getByRole('textbox', { name: 'Lead time' }) as HTMLInputElement;
    const reason = screen.getByRole('textbox', {
      name: /^Reason for the change/,
    }) as HTMLTextAreaElement;
    expect(leadTime.readOnly).toBe(false);
    expect(reason.readOnly).toBe(false);

    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Keep NorthMES values for this operation' }),
    );

    expect(leadTime.readOnly).toBe(true);
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).readOnly).toBe(true);
    expect(reason.readOnly).toBe(true);
    expect(
      screen.getByText('Turn on Keep NorthMES values to change the operation and give the reason.'),
    ).toBeTruthy();
  });
});

describe('the Routing section of an article page (design #729, RO6)', () => {
  it('#729 leads from an article with a routing to it, and says when an article has none', async () => {
    const bracketArticle = article('20-1001', 'Bracket L');
    renderCoreAt(coreLinks.articles.article({ plant, articleId: bracketArticle.id }).href, [
      articleQuery(bracketArticle),
      viewerQuery(['core.article:read']),
    ]);
    const section = await screen.findByRole('region', { name: 'Routing' });
    expect(
      within(section)
        .getByRole('link', { name: 'Open the routing of Bracket L' })
        .getAttribute('href'),
    ).toBe(bracket);

    cleanup();
    const axle = article('AX-500', 'Axle 20 mm');
    renderCoreAt(coreLinks.articles.article({ plant, articleId: axle.id }).href, [
      articleQuery(axle),
      viewerQuery(['core.article:read']),
    ]);
    const none = await screen.findByRole('region', { name: 'Routing' });
    expect(none.textContent).toContain('The fixture G1 has no routing for Axle 20 mm.');
  });

  it('#729 says so when the routing cannot be loaded, instead of loading for ever', async () => {
    const axle = article('AX-500', 'Axle 20 mm');
    renderCoreAt(
      coreLinks.articles.article({ plant, articleId: axle.id }).href,
      [articleQuery(axle), viewerQuery(['core.article:read'])],
      {
        routingsSource: {
          load: async () => {
            throw new Error('down');
          },
        },
      },
    );
    const section = await screen.findByRole('region', { name: 'Routing' });
    await within(section).findByText(
      'The routing could not be loaded. Reload the page to try again.',
    );
  });
});
