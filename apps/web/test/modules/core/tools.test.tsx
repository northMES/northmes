// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { MockLink } from '@apollo/client/testing';
import { coreLinks } from '@northmes/core-contracts';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { GraphQLError } from 'graphql';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreOperationTools } from '../../../src/modules/core/operation-tools.graphql.ts';
import { CoreUpdateTool } from '../../../src/modules/core/screens/edit-tool/update-tool.graphql.ts';
import { CoreCreateTool } from '../../../src/modules/core/screens/new-tool/create-tool.graphql.ts';
import { CoreTool } from '../../../src/modules/core/tool.graphql.ts';
import { CoreTools } from '../../../src/modules/core/tools.graphql.ts';
import { companiesQuery, viewerQuery } from './access-fixtures.ts';
import {
  answeredAfter,
  holdRequests,
  lastChanged,
  plant,
  renderCoreAt,
  spoken,
} from './core-app.tsx';

afterEach(cleanup);

/** The text of each cell of a table's own body rows. */
function bodyRows(table: HTMLElement): string[][] {
  return Array.from(table.querySelectorAll(':scope > tbody > tr')).map((row) =>
    Array.from(row.querySelectorAll(':scope > td:not([aria-hidden])')).map(
      (cell) => cell.textContent ?? '',
    ),
  );
}

/** The status line above the list. */
function statusLine(): string {
  return document.querySelector('[data-list-status]')?.textContent ?? '';
}
/** The textbox named label. */
function field(label: string): HTMLInputElement {
  return screen.getByRole('textbox', { name: label }) as HTMLInputElement;
}
/** A fictional id made from a code and a kind digit, so each row's id is stable across tests. */
function idOf(code: string, kind: string): string {
  const digits = [...code].map((char) => char.charCodeAt(0).toString(16)).join('');
  return `019a0000-0000-700${kind}-8000-${digits.padStart(12, '0').slice(-12)}`;
}

type Tool = ReturnType<typeof tool>;
function tool(
  code: string,
  name: string,
  {
    scope = 'plant',
    version = 1,
    archivedAt = null,
  }: {
    scope?: 'company' | 'plant';
    version?: number;
    archivedAt?: string | null;
  } = {},
) {
  return {
    __typename: 'Tool' as const,
    id: idOf(code, '0'),
    code,
    name,
    scope,
    version,
    archivedAt,
    updatedAt: lastChanged,
  };
}
/** A connection page of `nodes`, with the cursor of the next page when there is one. */
function connection(typename: string, nodes: readonly { __typename: string }[], next?: string) {
  return {
    __typename: `${typename}Connection`,
    totalCount: nodes.length,
    pageInfo: { __typename: 'PageInfo', hasNextPage: next !== undefined, endCursor: next ?? null },
    edges: nodes.map((node) => ({ __typename: `${typename}Edge`, node })),
  };
}

/**
 * coreTools, with or without the archived ones, answered with these tools: the first
 * page, or with `after` and `next` the page after that cursor and the cursor of the page after it.
 */
function toolsQuery(
  tools: readonly Tool[],
  includeArchived = false,
  { after, next, search }: { after?: string; next?: string; search?: string } = {},
): MockLink.MockedResponse {
  return {
    request: {
      query: CoreTools,
      variables: { includeArchived, ...(after && { after }), ...(search && { search }) },
    },
    result: { data: { coreTools: connection('Tool', tools, next) } },
  };
}

const asm = tool('ASM', 'Assembly die');
const heat = tool('HEAT', 'Heat treatment', { scope: 'company' });
const mach = tool('MACH', 'Mould');
/** Every tool permission at the plant, and at the company with company. */
function admin(company = false): MockLink.MockedResponse {
  const all = ['read', 'create', 'update', 'archive'].map((action) => `core.tool:${action}`);
  return viewerQuery(all, company ? all : []);
}

const tools = coreLinks.tools({ plant }).href;
const newTool = coreLinks.tools.new({ plant }).href;

function toolQuery(found: Tool): MockLink.MockedResponse {
  return {
    request: { query: CoreTool, variables: { id: found.id } },
    result: { data: { coreTool: found } },
  };
}

describe('Tools', () => {
  it('E06-S06 announces a failed usage lookup and the empty result after retry', async () => {
    const request = { query: CoreOperationTools, variables: { toolId: asm.id } };
    renderCoreAt(coreLinks.tools.tool({ plant, toolId: asm.id }).href, [
      companiesQuery(),
      viewerQuery(['core.tool:read', 'core.article:read', 'core.routing:read']),
      toolQuery(asm),
      { request, error: new Error('offline') },
      { request, result: { data: { coreOperationTools: connection('OperationTool', []) } } },
    ]);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await waitFor(() => expect(spoken()).toBe('Loading operations…'));
    await waitFor(() => expect(spoken()).toBe('Could not load operations.'));
    await userEvent.click(retry);
    await waitFor(() => expect(spoken()).toBe('No operations use this tool at this plant.'));
  });
  it('E06-S06 links to routings from both pages of tool usages', async () => {
    function usages(articleNumber: string, after?: string) {
      const node = {
        __typename: 'OperationTool',
        id: `link-${articleNumber}`,
        version: 1,
        toolId: asm.id,
        code: asm.code,
        name: asm.name,
        archived: false,
        articleNumber,
        operationNumber: 10,
        routingOperationId: `saw-${articleNumber}`,
        piecesPerCycle: null,
      };
      return {
        request: { query: CoreOperationTools, variables: { toolId: asm.id, after } },
        result: {
          data: {
            coreOperationTools: connection('OperationTool', [node], after ? undefined : 'more'),
          },
        },
      };
    }
    renderCoreAt(coreLinks.tools.tool({ plant, toolId: asm.id }).href, [
      companiesQuery(),
      viewerQuery(['core.tool:read', 'core.article:read', 'core.routing:read']),
      toolQuery(asm),
      usages('AXLE'),
      usages('BOARD', 'more'),
    ]);
    for (const articleNumber of ['AXLE', 'BOARD']) {
      const link = await screen.findByRole('link', { name: `${articleNumber}, operation 10` });
      expect(link.getAttribute('href')).toBe(
        coreLinks.routings.routing({ plant, articleNumber }).href,
      );
    }
    await waitFor(() => expect(spoken()).toBe('2 operations use this tool at this plant.'));
  });
  it('#729 explains unsupported preview filters and removes only those filters on request', async () => {
    const router = renderCoreAt(
      coreLinks.tools({ plant }, { scope: 'plant', source: 'import', unused: '1' }).href,
      [companiesQuery(), admin(), toolsQuery([asm, heat]), toolsQuery([asm, heat], true)],
    );
    await screen.findByRole('link', { name: 'ASM' });
    expect(screen.queryByRole('link', { name: 'HEAT' })).toBeNull();
    expect(screen.getByText(/Filters not applied: Source, Not used only/)).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({
        scope: 'plant',
        source: 'import',
        unused: 1,
        archived: 1,
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove unavailable filters' }));
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ scope: 'plant', archived: 1 }),
    );
  });
  it('#729 an old code link opens the exact visible tool even when a partial match comes first', async () => {
    const archived = tool('T-311', 'Die', { archivedAt: lastChanged });
    const router = renderCoreAt(coreLinks.tools.tool({ plant, toolId: 'T-311' }).href, [
      companiesQuery(),
      admin(),
      toolsQuery([tool('T-3110', 'Other')], true, { next: 'second', search: 'T-311' }),
      toolsQuery([archived], true, { after: 'second', search: 'T-311' }),
      toolQuery(archived),
    ]);
    await screen.findByText('Archived');
    expect(router.state.location.pathname).toBe(
      coreLinks.tools.tool({ plant, toolId: archived.id }).href,
    );
  });

  it('#729 a name match alone never opens a tool from an old code link', async () => {
    renderCoreAt(coreLinks.tools.tool({ plant, toolId: 'T-311' }).href, [
      companiesQuery(),
      admin(),
      toolsQuery([tool('OTHER', 'T-311')], true, { search: 'T-311' }),
    ]);
    await screen.findByRole('link', { name: 'Back to Tools' });
    expect(screen.queryByRole('link', { name: 'Edit tool' })).toBeNull();
  });

  it('#729 a plant admin opening the edit URL of a company tool sees a read-only form', async () => {
    renderCoreAt(coreLinks.tools.tool.edit({ plant, toolId: heat.id }).href, [
      companiesQuery(),
      admin(),
      toolQuery(heat),
    ]);
    await screen.findByText(/a change to a company tool needs the permission at the company/);
    expect(field('Name').readOnly).toBe(true);
    expect(field('Code').readOnly).toBe(true);
    expect(screen.queryByRole('button', { name: 'Save tool' })).toBeNull();
  });

  it('#729 a conflicting edit keeps the draft until Reload and saves against the newer version', async () => {
    const user = userEvent.setup();
    const newer = { ...mach, name: 'Small mould', version: 2 };
    const input = { id: mach.id, code: 'MACH', name: 'Mould A', expectedVersion: 1 };
    renderCoreAt(coreLinks.tools.tool.edit({ plant, toolId: mach.id }).href, [
      companiesQuery(),
      admin(),
      toolQuery(mach),
      {
        request: { query: CoreUpdateTool, variables: { input } },
        result: {
          errors: [
            new GraphQLError('Conflict', {
              extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
            }),
          ],
        },
      },
      toolQuery(newer),
      {
        request: {
          query: CoreUpdateTool,
          variables: {
            input: { ...input, code: 'DIE', name: 'Small mould B', expectedVersion: 2 },
          },
        },
        result: {
          data: { coreUpdateTool: { ...newer, code: 'DIE', name: 'Small mould B', version: 3 } },
        },
      },
    ]);
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), ' A');
    await user.click(screen.getByRole('button', { name: 'Save tool' }));
    const reload = await screen.findByRole('button', { name: /Reload/ });
    expect(field('Name').value).toBe('Mould A');
    await user.click(reload);
    await waitFor(() => expect(field('Name').value).toBe('Small mould'));
    await user.type(field('Name'), ' B');
    await user.clear(field('Code'));
    await user.type(field('Code'), 'DIE');
    await user.click(screen.getByRole('button', { name: 'Save tool' }));
    await screen.findByRole('heading', { level: 1, name: 'Tool DIE' });
    expect(screen.getByText('Small mould B', { selector: 'dd' })).toBeTruthy();
  });

  it('#729 TO1 offers Edit only on the tools the user may change, and New tool only to a holder of core.tool:create', async () => {
    renderCoreAt(
      tools,
      [
        viewerQuery(['core.tool:read', 'core.tool:update']),
        toolsQuery([asm, heat]),
        companiesQuery(),
      ],
      { hold: answeredAfter('CoreViewer', 'CoreTools') },
    );
    const table = await screen.findByRole('table', { name: 'Tools of Plant A' });

    await waitFor(() => expect(bodyRows(table)).toHaveLength(2));
    expect(within(table).getByRole('link', { name: 'Edit ASM' })).toBeTruthy();
    expect(within(table).queryByRole('link', { name: 'Edit HEAT' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'New tool' })).toBeNull();
  });

  it('#729 TO1 reads every page of the tools, past the first', async () => {
    renderCoreAt(tools, [
      toolsQuery([asm, heat], false, { next: 'page-2' }),
      toolsQuery([mach], false, { after: 'page-2' }),
      companiesQuery(),
      admin(),
    ]);
    const table = await screen.findByRole('table', { name: 'Tools of Plant A' });
    await waitFor(() =>
      expect(bodyRows(table).map((row) => row[0])).toEqual(['ASM', 'HEAT', 'MACH']),
    );
  });

  it('#729 refreshes a partially cached first page before requesting tool 101 again', async () => {
    const first = Array.from({ length: 100 }, (_, i) => tool(`A${100 + i}`, 'Die'));
    let revisiting = false;
    let continuations = 0;
    const refresh = holdRequests(({ operationName, variables }) => {
      if (operationName !== 'CoreTools' || !revisiting) return false;
      if (variables.after) continuations++;
      return !variables.after;
    });
    const router = renderCoreAt(
      tools,
      [
        companiesQuery(),
        admin(),
        toolsQuery(first, false, { next: 'page-2' }),
        {
          request: { query: CoreTools, variables: { includeArchived: false, after: 'page-2' } },
          error: new Error('Offline'),
        },
        toolsQuery(first, false, { next: 'page-2' }),
        toolsQuery([mach], false, { after: 'page-2' }),
      ],
      { hold: refresh.link },
    );
    await screen.findByText('Could not load tools');
    await router.navigate({ to: newTool });
    await screen.findByRole('textbox', { name: 'Code' });
    revisiting = true;
    await router.navigate({ to: tools });
    await waitFor(() => expect(statusLine()).toMatch(/^100 tools\./));
    expect(continuations).toBe(0);
    refresh.release();
    await waitFor(() => expect(statusLine()).toMatch(/^101 tools\./));
    expect(continuations).toBe(1);
  });

  it('#729 clears a failed second page when returning to a single page of active tools', async () => {
    renderCoreAt(tools, [
      companiesQuery(),
      admin(),
      toolsQuery([asm], false, { next: 'page-2' }),
      {
        request: { query: CoreTools, variables: { includeArchived: false, after: 'page-2' } },
        error: new Error('Offline'),
      },
      toolsQuery([asm, heat, mach], true),
      toolsQuery([mach]),
    ]);
    await screen.findByText('Could not load tools');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
    await screen.findByRole('link', { name: 'HEAT' });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
    await waitFor(() =>
      expect(bodyRows(screen.getByRole('table')).map((row) => row[0])).toEqual(['MACH']),
    );
    expect(screen.queryByText('Could not load tools')).toBeNull();
  });

  it('#729 follows the same refreshed cursor again after returning to active tools', async () => {
    renderCoreAt(tools, [
      companiesQuery(),
      admin(),
      toolsQuery([asm], false, { next: 'page-2' }),
      toolsQuery([mach], false, { after: 'page-2' }),
      toolsQuery([asm, heat, mach], true),
      toolsQuery([asm], false, { next: 'page-2' }),
      toolsQuery([tool('NEW', 'New mould')], false, { after: 'page-2' }),
    ]);
    await screen.findByRole('link', { name: 'MACH' });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
    await screen.findByRole('link', { name: 'HEAT' });
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
    await screen.findByRole('link', { name: 'NEW' });
    expect(statusLine()).toMatch(/^2 tools\./);
  });

  it('#729 TO1 filters by Scope through its menu and from the URL, with a chip and Clear filters that gives focus back to Search', async () => {
    const router = renderCoreAt(`${tools}?source=plant`, [
      toolsQuery([asm, heat, mach]),
      companiesQuery(),
      admin(),
    ]);
    const table = await screen.findByRole('table', { name: 'Tools of Plant A' });
    await waitFor(() => expect(bodyRows(table)).toHaveLength(3));

    await userEvent.click(screen.getByRole('button', { name: 'Scope' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: /^Acme AB/ }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ source: 'plant', scope: 'company' }),
    );
    expect(bodyRows(table).map((row) => row[0])).toEqual(['HEAT']);
    expect(statusLine()).toMatch(/^1 tool\./);
    await userEvent.click(screen.getByRole('button', { name: 'Remove the scope filter' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ source: 'plant' }));

    await userEvent.click(screen.getByRole('button', { name: 'Scope' }));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: /^Plant A/ }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(bodyRows(table).map((row) => row[0])).toEqual(['ASM', 'MACH']));
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(router.state.location.search).toEqual({ source: 'plant' }));
    expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  });

  it('#729 locks code, name and scope while saving a tool', async () => {
    const user = userEvent.setup();
    const held = holdRequests(({ operationName }) => operationName === 'CoreCreateTool');
    renderCoreAt(
      newTool,
      [
        companiesQuery(),
        admin(true),
        {
          request: { query: CoreCreateTool, variables: () => true },
          error: new Error('Offline'),
        },
      ],
      { hold: held.link },
    );
    await user.type(await screen.findByRole('textbox', { name: 'Code' }), 'ASM');
    await user.type(field('Name'), 'Assembly die');
    await user.click(screen.getByRole('button', { name: 'Save tool' }));
    await user.click(screen.getByRole('radio', { name: /^Acme AB/ }));
    expect(screen.getByRole('radio', { name: 'Plant A', checked: true })).toBeTruthy();
    expect(field('Code').readOnly).toBe(true);
    expect(field('Name').readOnly).toBe(true);
    held.release();
    await screen.findByText('Could not save the tool');
    expect(field('Name').readOnly).toBe(false);
  });

  it.each(['code', 'name', 'scope'])(
    '#729 keeps the draft when a lost create response returns a different %s on retry',
    async (changed) => {
      const user = userEvent.setup();
      let id = '';
      renderCoreAt(newTool, [
        companiesQuery(),
        admin(true),
        {
          request: {
            query: CoreCreateTool,
            variables: ({ input }) => {
              id = input.id;
              return (
                input.code === 'ASM' && input.name === 'Assembly die' && input.scope === 'plant'
              );
            },
          },
          error: new Error('Lost response'),
        },
        {
          request: { query: CoreCreateTool, variables: ({ input }) => input.id === id },
          result: () => ({ data: { coreCreateTool: { ...asm, id } } }),
        },
      ]);
      await user.type(await screen.findByRole('textbox', { name: 'Code' }), 'ASM');
      await user.type(field('Name'), 'Assembly die');
      await user.click(screen.getByRole('button', { name: 'Save tool' }));
      await screen.findByText('Your entries are kept. Try again.');
      if (changed === 'scope') await user.click(screen.getByRole('radio', { name: /^Acme AB/ }));
      else await user.type(field(changed === 'code' ? 'Code' : 'Name'), '2');
      await user.click(screen.getByRole('button', { name: 'Save tool' }));
      const saved = await screen.findByRole('link', { name: /Open saved tool ASM/ });
      expect(saved.getAttribute('href')).toBe(coreLinks.tools.tool({ plant, toolId: id }).href);
      expect(saved.getAttribute('target')).toBe('_blank');
      expect(field('Code').value).toBe(changed === 'code' ? 'ASM2' : 'ASM');
      expect(field('Name').value).toBe(changed === 'name' ? 'Assembly die2' : 'Assembly die');
      expect(
        screen.getByRole('radio', { name: /^Acme AB/, checked: changed === 'scope' }),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save tool' })).toBeNull();
    },
  );

  it('#729 New tool puts a taken code on Code and keeps the entries', async () => {
    const user = userEvent.setup();
    renderCoreAt(newTool, [
      companiesQuery(),
      admin(true),
      {
        request: {
          query: CoreCreateTool,
          variables: () => true,
        },
        result: {
          errors: [
            new GraphQLError('Code taken', {
              extensions: {
                code: 'BAD_REQUEST',
                errorCode: 'core.code_taken',
                fieldErrors: [{ path: ['code'], code: 'core.code_taken', message: 'taken' }],
              },
            }),
          ],
        },
      } as MockLink.MockedResponse,
    ]);
    await user.type(await screen.findByRole('textbox', { name: 'Code' }), 'HEAT');
    await user.type(field('Name'), 'Heat');
    await user.click(screen.getByRole('button', { name: 'Save tool' }));

    expect(
      (await screen.findAllByText('Code HEAT is already in use here. Choose another code.')).length,
    ).toBeGreaterThan(0);
    expect(field('Code').value).toBe('HEAT');
  });
  it('#729 searches by tool name and code with the scope in the URL', async () => {
    renderCoreAt(coreLinks.tools({ plant }, { scope: 'plant', q: 'mould' }).href, [
      toolsQuery([asm, heat, mach]),
      companiesQuery(),
      admin(),
    ]);
    const table = await screen.findByRole('table', { name: 'Tools of Plant A' });
    await waitFor(() => expect(bodyRows(table).map((row) => row[0])).toEqual(['MACH']));
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'asm');
    await waitFor(() => expect(bodyRows(table).map((row) => row[0])).toEqual(['ASM']));
  });
});
