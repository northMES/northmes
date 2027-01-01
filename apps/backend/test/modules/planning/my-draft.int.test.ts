// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  givenCompany,
  hostFactoryWithPlugins,
  queryAsCore,
  signIn,
  signInAt,
  statementsDuring,
} from '@northmes/backend/testing';
import {
  createTestApp,
  gqlClient,
  query,
  type TestApp,
  useTestDatabase,
  withClient,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { maintenanceWindow } from '../../fixtures/plugins/maintenance-window.ts';

const fields =
  'version changes { jobOrderId displayNumber equipmentId baseVersion status setupStartAt runStartAt endAt plannedRunS plannedSetupS }';
const reservations = '{planningMyDraft{changes{status heldByOther holderIsMe}}}';
const identity = 'status holderName takenAt changedByName operationLocked';
const conflicts = `{planningMyDraft{changes{${identity}} splits{${identity}}}}`;
const read = `{planningMyDraft{${fields}}}`;
const setLock = `mutation($input:PlanningSetOperationLockedInput!){
  planningSetOperationLocked(input:$input){id version isLocked}
}`;
const lockInput = (operationId: string, locked = true, expectedVersion = 1) => ({
  input: { operationId, locked, expectedVersion },
});
const save = `mutation($input:PlanningCommitScheduleChangesInput!){planningCommitScheduleChanges(input:$input){${fields}}}`;
const replace = `mutation($input:PlanningReplaceDraftInput!){planningReplaceDraft(input:$input){${fields}}}`;
const input = (version: number, ...moves: unknown[]) => ({
  input: { version, moves: JSON.stringify(moves) },
});

describe('E07-S03 planner drafts', () => {
  const db = useTestDatabase();
  let app: TestApp;
  beforeAll(async () => {
    const hostFactory = hostFactoryWithPlugins([
      { manifest: maintenanceWindow, migrationsDir: '' },
    ]);
    app = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });
  async function setup(plants = 1) {
    const {
      company,
      plants: [plant, sibling],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants });
    if (!plant || !slug) throw new Error('Missing plant');
    const url = await app.app.getUrl();
    const planner = async () =>
      gqlClient(url, { headers: await signInAt(app.app, db.ownerUrl, plant) });
    const client = await planner();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const viewer = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
    return { plant, sibling, slug, company, planner, client, viewer };
  }
  async function plan({ retoolSeconds = 0, plants = 1 } = {}) {
    const place = await setup(plants);
    const { client, company, plant } = place;
    const article = await givenArticle(db.ownerUrl, {
      code: 'BR',
      name: 'Bracket',
      plants: [plant],
    });
    const groupId = randomUUID(),
      equipmentId = randomUUID();
    const operations = await queryAsCore<{ id: string }>(
      db.ownerUrl,
      `with route as (
    insert into core.routing(scope_id,article_id,article_edit_scope_id) values($1,$2,$3) returning id)
    insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit,retool_time_entry_value,retool_time_entry_unit)
    select $1,route.id,step,'Cut',60,'SECOND', $4,'SECOND' from route cross join generate_series(1,2) step returning id`,
      [company, article, plant, retoolSeconds],
    );
    async function create(name: string, fields: Record<string, unknown>) {
      const answer = await client.send(
        `mutation($input:Core${name}Input!){core${name}(input:$input){id}}`,
        { input: { id: randomUUID(), ...fields } },
      );
      expect(answer.errors).toBeUndefined();
    }
    await create('CreateEquipmentGroup', { id: groupId, code: 'G', name: 'Saws', scope: 'plant' });
    await create('CreateEquipment', {
      id: equipmentId,
      groupId,
      code: 'S1',
      name: 'Saw',
      isPlannable: true,
    });
    await create('CreateCalendarVersion', {
      timeZone: 'UTC',
      productionDayStart: '06:00',
      effectiveFrom: '2026-10-19',
      weeksJson: JSON.stringify([[{ isoWeekday: 1, start: '06:00', end: '16:00', breaks: [] }]]),
    });
    for (const op of operations)
      await create('AddOperationEquipment', {
        equipmentId,
        routingOperationId: op.id,
        isDefault: true,
      });
    async function release(number?: string) {
      const orderId = randomUUID();
      expect(
        (
          await client.send(
            `mutation($input:PlanningCreateProductionOrderInput!){planningCreateProductionOrder(input:$input){id}}`,
            {
              input: {
                id: orderId,
                number,
                articleId: article,
                quantity: '10',
                deadlineDate: '2030-01-08',
              },
            },
          )
        ).errors,
      ).toBeUndefined();
      expect(
        (
          await client.send(
            `mutation($input:PlanningReleaseProductionOrderInput!){planningReleaseProductionOrder(input:$input){id}}`,
            { input: { id: orderId, expectedVersion: 1 } },
          )
        ).errors,
      ).toBeUndefined();
      const jobs = await client.send<{
        planningJobOrders: { edges: { node: { id: string; operation: { id: string } } }[] };
      }>(
        `query($id:ID!){planningJobOrders(productionOrderId:$id,first:10){edges{node{id operation{id}}}}}`,
        { id: orderId },
      );
      const [first, second] =
        jobs.data?.planningJobOrders.edges.map(({ node }, i) => ({
          jobOrderId: node.id,
          equipmentId,
          baseVersion: 1,
          setupStartAt: `2030-01-07T0${7 + i}:00:00.000Z`,
        })) ?? [];
      if (!first || !second) throw new Error('Missing released jobs');
      const operationId = jobs.data?.planningJobOrders.edges[0]?.node.operation.id;
      if (!operationId) throw new Error('Missing released operation');
      return { first, second, orderId, operationId };
    }
    async function assignTool(pieces: number | null) {
      const toolId = randomUUID();
      await create('CreateTool', { id: toolId, code: `T${pieces}`, name: 'Mould', scope: 'plant' });
      const { authorization } = await signIn(app.app, db.ownerUrl, [
        {
          scopeId: company,
          permissions: [
            'core.routing:manage',
            'core.routing:read',
            'core.tool:read',
            'core.article:read',
          ],
        },
      ]);
      const manager = gqlClient(await app.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': place.slug },
      });
      const id = randomUUID();
      const command = (action: 'Add' | 'Update' | 'Remove', fields: Record<string, unknown>) =>
        manager.send(
          `mutation($input:Core${action}OperationToolInput!){core${action}OperationTool(input:$input){id}}`,
          { input: { id, ...fields } },
        );
      expect(
        await command('Add', {
          routingOperationId: operations[0]?.id,
          toolId,
          piecesPerCycle: pieces?.toString(),
        }),
      ).toMatchObject({ data: { coreAddOperationTool: { id } } });
      return {
        toolId,
        assignmentId: id,
        update: (piecesPerCycle: string) =>
          command('Update', { expectedVersion: 1, piecesPerCycle }),
        remove: () => command('Remove', { expectedVersion: 1 }),
      };
    }
    return { ...place, ...(await release()), release, create, assignTool };
  }
  it('limits tool choices to active assignments here and checks tool access when editing', async () => {
    const { client, first, second, orderId, slug, plant, assignTool } = await plan();
    const { toolId } = await assignTool(8);
    const tools = `query($id:ID!){planningGanttTools(orderIds:[$id],first:10){toolId}}`;
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      {
        scopeId: plant,
        permissions: [
          'planning.productionOrder:read',
          'planning.jobOrder:lock',
          'core.routing:read',
          'core.article:read',
        ],
      },
    ]);
    const limited = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    expect((await limited.send(tools, { id: orderId })).errors?.[0]?.extensions?.errorCode).toBe(
      'core.forbidden',
    );
    expect(
      (await limited.send(replace, input(0, { ...first, toolId }))).errors?.[0]?.extensions
        ?.errorCode,
    ).toBe('core.forbidden');
    expect((await client.send(tools, { id: orderId })).data).toEqual({
      planningGanttTools: [{ toolId }],
    });
    expect(
      (await client.send(replace, input(0, { ...second, toolId }))).errors?.[0]?.extensions
        ?.errorCode,
    ).toBe('planning.job_order.tool_unavailable');
    expect((await client.send(replace, input(0, { ...first, toolId }))).errors).toBeUndefined();
    expect(
      (
        await client.send(
          `mutation($id:ID!){coreArchiveTool(input:{id:$id,expectedVersion:1}){id}}`,
          { id: toolId },
        )
      ).errors,
    ).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions?.errorCode,
    ).toBe('planning.schedule_conflict');
    expect((await client.send(tools, { id: orderId })).data).toEqual({ planningGanttTools: [] });
  });
  async function toolHistory(plant: string) {
    return db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'read saved tools' },
      async (tx) =>
        (
          await tx.query('select placement_tools from planning.schedule_commit order by revision')
        ).rows.map((row) => row.placement_tools),
    );
  }
  it('#1391 leaves tool history unknown for commits written by older servers', async () => {
    const { plant } = await setup();
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'legacy commit' },
      (tx) =>
        tx.query(
          `insert into planning.schedule_commit(scope_id,actor_id,revision,source,job_order_ids,conflicts)
         values($1,$2,1,'draft',array[$3::uuid],'[]')`,
          [plant, randomUUID(), randomUUID()],
        ),
    );
    expect(await toolHistory(plant)).toEqual([null]);
  });
  it('lets a planner correct unavailable tools one at a time and rechecks every tool on Save', async () => {
    const { client, first, release, assignTool, plant } = await plan();
    const other = (await release()).first;
    const a = await assignTool(8);
    const b = await assignTool(4);
    const original = { ...first, toolId: a.toolId };
    const remaining = { ...other, setupStartAt: '2030-01-07T09:00:00.000Z', toolId: b.toolId };
    expect((await client.send(replace, input(0, original, remaining))).errors).toBeUndefined();
    expect((await a.remove()).errors).toBeUndefined();
    expect((await b.remove()).errors).toBeUndefined();
    const cleared = { ...first, toolId: null };
    for (const edit of [{ setupStartAt: '2030-01-07T10:00:00.000Z' }, { toolId: a.toolId }]) {
      expect(
        await client.send(replace, input(1, cleared, { ...remaining, ...edit })),
      ).toMatchObject({
        errors: [{ extensions: { errorCode: 'planning.job_order.tool_unavailable' } }],
      });
    }
    expect((await client.send(replace, input(1, cleared, remaining))).errors).toBeUndefined();
    expect(await client.send(save, { input: { version: 2 } })).toMatchObject({
      errors: [
        {
          extensions: {
            errorCode: 'planning.schedule_conflict',
            details: {
              conflicts: [
                { jobOrderId: other.jobOrderId, reason: 'planning.job_order.tool_unavailable' },
              ],
            },
          },
        },
      ],
    });
    expect(await toolHistory(plant)).toEqual([]);
    expect(
      (
        await client.send(
          '{planningMyDraft{version changes{jobOrderId toolId plannedRunS setupStartAt}}}',
        )
      ).data,
    ).toEqual({
      planningMyDraft: {
        version: 2,
        changes: expect.arrayContaining([
          {
            jobOrderId: first.jobOrderId,
            toolId: null,
            plannedRunS: 600,
            setupStartAt: first.setupStartAt,
          },
          {
            jobOrderId: other.jobOrderId,
            toolId: b.toolId,
            plannedRunS: 180,
            setupStartAt: remaining.setupStartAt,
          },
        ]),
      },
    });
    expect(
      (await client.send(replace, input(2, cleared, { ...remaining, toolId: null }))).errors,
    ).toBeUndefined();
    expect((await client.send(save, { input: { version: 3 } })).errors).toBeUndefined();
  });
  it('refuses a tool assigned at a different plant', async () => {
    const [local, other] = await Promise.all([plan(), plan()]);
    const { toolId } = await other.assignTool(8);
    expect(
      (await local.client.send(replace, input(0, { ...local.first, toolId }))).errors?.[0]
        ?.extensions?.errorCode,
    ).toBe('planning.job_order.tool_unavailable');
  });
  it('refuses truncated tool lists and retains the draft choice for older clients', async () => {
    const { client, first, assignTool, orderId } = await plan();
    const { toolId } = await assignTool(8);
    await assignTool(null);
    const tools = `query($id:ID!){planningGanttTools(orderIds:[$id],first:1){toolId}}`;
    expect((await client.send(tools, { id: orderId })).errors?.[0]?.extensions?.errorCode).toBe(
      'planning.board.range_too_large',
    );
    expect((await client.send(replace, input(0, { ...first, toolId }))).errors).toBeUndefined();
    expect((await client.send(replace, input(1, first))).errors).toBeUndefined();
    expect((await client.send('{planningMyDraft{changes{toolId plannedRunS}}}')).data).toEqual({
      planningMyDraft: { changes: [{ toolId, plannedRunS: 120 }] },
    });
  });
  it('#1391 freezes, retains and clears a tool and keeps each selection private to the plant', async () => {
    const { client, first, assignTool, orderId, plant, sibling } = await plan({ plants: 2 });
    if (!sibling) throw new Error('Missing sibling plant');
    const { toolId, update } = await assignTool(8);
    const { toolId: inherited } = await assignTool(null);
    await queryAsCore(
      db.ownerUrl,
      `update core.operation_equipment set pieces_per_cycle=2 where equipment_id=$1`,
      [first.equipmentId],
    );
    const jobs = `query($id:ID!){planningJobOrders(productionOrderId:$id,first:10){edges{node{version toolId plannedRunS frozenRates{piecesPerCycle cycleSeconds}}}}}`;
    const placed = async () =>
      (
        await client.send<{ planningJobOrders: { edges: { node: unknown }[] } }>(jobs, {
          id: orderId,
        })
      ).data?.planningJobOrders.edges[0]?.node;
    async function commit(version: number, move: object) {
      expect((await client.send(replace, input(version, move))).errors).toBeUndefined();
      expect((await client.send(save, { input: { version: version + 1 } })).errors).toBeUndefined();
    }
    await commit(0, { ...first, toolId });
    expect((await update('5')).errors).toBeUndefined();
    expect(await placed()).toMatchObject({
      toolId,
      plannedRunS: 120,
      frozenRates: { piecesPerCycle: '8.000000', cycleSeconds: 60 },
    });
    const moved = { ...first, baseVersion: 2, setupStartAt: '2030-01-07T09:00:00.000Z' };
    await commit(2, moved);
    expect(await placed()).toMatchObject({ toolId, frozenRates: { piecesPerCycle: '5.000000' } });
    await commit(4, { ...moved, baseVersion: 3, toolId: inherited });
    expect(await placed()).toMatchObject({ toolId: inherited, plannedRunS: 300 });
    await commit(6, { ...moved, baseVersion: 4, toolId: null });
    expect(await placed()).toMatchObject({ version: 5, toolId: null, plannedRunS: 300 });
    const { jobOrderId } = first;
    expect(await toolHistory(plant)).toEqual([
      [{ jobOrderId, previousToolId: null, selectedToolId: toolId }],
      [{ jobOrderId, previousToolId: toolId, selectedToolId: toolId }],
      [{ jobOrderId, previousToolId: toolId, selectedToolId: inherited }],
      [{ jobOrderId, previousToolId: inherited, selectedToolId: null }],
    ]);
    expect(await toolHistory(sibling)).toEqual([]);
  });
  it('#1391 records the retained tool on the shortened source only and skips unchanged moves', async () => {
    const { client, first, plant, assignTool } = await plan();
    const { toolId } = await assignTool(null);
    const { jobOrderId } = first;
    expect((await client.send(replace, input(0, { ...first, toolId }))).errors).toBeUndefined();
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    expect(
      (await client.send(replace, input(2, { ...first, baseVersion: 2, toolId }))).errors,
    ).toBeUndefined();
    expect((await client.send(save, { input: { version: 3 } })).errors).toBeUndefined();
    const split = { jobOrderId, newJobOrderId: randomUUID(), baseVersion: 2, quantity: '4' };
    expect((await client.send(edit, splitInput(4, [split]))).errors).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 5, expectedSplitCount: 1 } })).errors,
    ).toBeUndefined();
    expect(await toolHistory(plant)).toEqual([
      [{ jobOrderId, previousToolId: null, selectedToolId: toolId }],
      [],
      [{ jobOrderId, previousToolId: toolId, selectedToolId: toolId }],
    ]);
  });
  it.each(['edit', 'remove', 'archive'])(
    'serializes Save with a concurrent tool %s',
    async (action) => {
      const { client, first, assignTool, plant, orderId } = await plan();
      const { toolId, assignmentId, update, remove } = await assignTool(8);
      expect((await client.send(replace, input(0, { ...first, toolId }))).errors).toBeUndefined();
      const { pending } = await db.command(
        {
          principal: { type: 'system', id: 'fixture' },
          scopes: [plant],
          reason: 'edit during Save',
        },
        async (tx) => {
          // A shared placement lock queues the exclusive tool change. Save must wait behind it.
          await tx.query(
            `select pg_advisory_xact_lock_shared(hashtextextended('core.placement-tool:' || $1::text, 0))`,
            [toolId],
          );
          async function waitingWriter(blocker: number | null) {
            const deadline = Date.now() + 3000;
            while (true) {
              const waiting = await tx.query<{ pid: number }>(
                `select pid from pg_stat_activity
                where datname=current_database() and coalesce($1::int,pg_backend_pid())=any(pg_blocking_pids(pid))`,
                [blocker],
              );
              if (waiting.rows[0]) return waiting.rows[0].pid;
              if (Date.now() > deadline)
                throw new Error(
                  blocker
                    ? 'Save did not wait for the tool change'
                    : 'Tool change did not reach the placement lock',
                );
              await tx.query('select pg_stat_clear_snapshot()');
            }
          }
          const change =
            action === 'edit'
              ? update('2')
              : action === 'remove'
                ? remove()
                : client.send(
                    `mutation($id:ID!){coreArchiveTool(input:{id:$id,expectedVersion:1}){id}}`,
                    { id: toolId },
                  );
          const writer = await waitingWriter(null);
          const pending = Promise.all([change, client.send(save, { input: { version: 1 } })]);
          await waitingWriter(writer);
          return { pending };
        },
      );
      const [change, result] = await pending;
      expect(change.errors).toBeUndefined();
      expect(change.data).toEqual(
        action === 'edit'
          ? { coreUpdateOperationTool: { id: assignmentId } }
          : action === 'remove'
            ? { coreRemoveOperationTool: { id: assignmentId } }
            : { coreArchiveTool: { id: toolId } },
      );
      if (action !== 'edit') {
        expect(result.errors?.[0]?.extensions?.errorCode).toBe('planning.schedule_conflict');
        return;
      }
      expect(result.errors).toBeUndefined();
      expect(
        await client.send(
          `query($id:ID!){planningJobOrders(productionOrderId:$id,first:10){edges{node{toolId plannedRunS}}}}`,
          { id: orderId },
        ),
      ).toMatchObject({
        data: {
          planningJobOrders: {
            edges: [{ node: { toolId, plannedRunS: 300 } }, { node: { toolId: null } }],
          },
        },
      });
    },
  );
  it('reads setup and run durations from the private placement only when requested', async () => {
    const { client, first, orderId, assignTool } = await plan();
    const { toolId } = await assignTool(4);
    const jobs = `query($id:ID!, $draft:Boolean!){
      planningJobOrders(productionOrderId:$id,withMyDraft:$draft,first:1){
        edges{node{toolId plannedSetupS plannedRunS runStartAt endAt}}
      }
    }`;
    const readJob = async (draft: boolean) => {
      const result = await client.send<{ planningJobOrders: { edges: { node: unknown }[] } }>(
        jobs,
        { id: orderId, draft },
      );
      expect(result.errors).toBeUndefined();
      return result.data?.planningJobOrders.edges[0]?.node;
    };
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const saved = {
      toolId: null,
      plannedSetupS: 0,
      plannedRunS: 600,
      runStartAt: '2030-01-07T07:00:00.000Z',
      endAt: '2030-01-07T07:10:00.000Z',
    };
    expect(await readJob(true)).toEqual(saved);
    expect(await readJob(false)).toMatchObject({ plannedSetupS: null, plannedRunS: null });
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    const move = { ...first, baseVersion: 2, toolId };
    expect((await client.send(replace, input(2, move))).errors).toBeUndefined();
    expect(await readJob(true)).toEqual({
      ...saved,
      toolId,
      plannedRunS: 180,
      endAt: '2030-01-07T07:03:00.000Z',
    });
    expect(await readJob(false)).toEqual(saved);
  });
  it('validates compact tool moves together with ordinary moves before replacing the draft', async () => {
    const { client, first, assignTool } = await plan();
    const { toolId } = await assignTool(8);
    const move = [first.jobOrderId, first.equipmentId, first.baseVersion, first.setupStartAt];
    for (const invalid of [[move, first], [[...move, 'invalid']], [[...move, null, null]]]) {
      expect(
        (await client.send(replace, input(0, ...invalid))).errors?.[0]?.extensions,
      ).toMatchObject({
        code: 'BAD_USER_INPUT',
      });
    }
    for (const [version, tuple, expected] of [
      [0, [...move, toolId], toolId],
      [1, move, toolId],
      [2, [...move, null], null],
    ] as const) {
      expect((await client.send(replace, input(version, tuple))).errors).toBeUndefined();
      expect((await client.send('{planningMyDraft{changes{toolId}}}')).data).toEqual({
        planningMyDraft: { changes: [{ toolId: expected }] },
      });
    }
  });

  const splitFields =
    'version splits { jobOrderId newJobOrderId baseVersion quantity status productionOrderId holderIsMe heldByOther }';
  const edit = `mutation($input:PlanningReplaceDraftInput!){planningReplaceDraft(input:$input){${splitFields}}}`;
  const splitInput = (version: number, splits: unknown[], ...moves: unknown[]) => ({
    input: { ...input(version, ...moves).input, splits: JSON.stringify(splits) },
  });
  it('DR1 keeps splits private and reserved through older clients until explicit discard', async () => {
    const { client, viewer, first, second, planner, orderId } = await plan();
    const other = await planner();
    const split = {
      jobOrderId: first.jobOrderId,
      newJobOrderId: randomUUID(),
      baseVersion: 1,
      quantity: '2.125',
    };
    const request = splitInput(0, [split]);
    expect((await viewer.send(edit, request)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.forbidden',
    });
    expect((await client.send(edit, request)).errors).toBeUndefined();
    expect((await client.send(replace, input(1))).errors).toBeUndefined();
    const mine = `{planningMyDraft{${splitFields}}}`;
    expect(await client.send(mine)).toMatchObject({
      data: {
        planningMyDraft: {
          version: 2,
          splits: [
            {
              ...split,
              quantity: '2.125000',
              status: 'OK',
              productionOrderId: orderId,
              holderIsMe: true,
              heldByOther: false,
            },
          ],
        },
      },
    });
    expect(await other.send(mine)).toMatchObject({
      data: { planningMyDraft: { version: 0, splits: [] } },
    });
    const table = `query($draft:Boolean!){planningJobOrders(productionOrderId:"${orderId}",withMyDraft:$draft,first:10){
      edges{node{id draftSplitQuantity equipmentId}}}}`;
    for (const [reader, draft, expected] of [
      [other, true, null],
      [client, false, null],
      [client, true, '2.125000'],
    ] as const) {
      expect(await reader.send(table, { draft })).toMatchObject({
        data: {
          planningJobOrders: {
            edges: expect.arrayContaining([
              { node: { id: first.jobOrderId, draftSplitQuantity: expected, equipmentId: null } },
            ]),
          },
        },
      });
    }
    expect((await other.send(replace, input(0, second))).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.order_locked',
    });
    expect((await client.send(edit, splitInput(2, []))).errors).toBeUndefined();
    expect((await other.send(replace, input(0, second))).errors).toBeUndefined();
  });
  const jobsQuery = `query($id:ID!){planningJobOrders(productionOrderId:$id,first:10){
    edges{node{id version displayNumber quantity equipmentId plannedRunS plannedSetupS endAt operationStatus}}}}`;
  it('DR2 requires the split count on Save even after a move-only client replaces moves', async () => {
    const { client, first, second, orderId } = await plan();
    const split = {
      jobOrderId: second.jobOrderId,
      newJobOrderId: randomUUID(),
      baseVersion: 1,
      quantity: '1.25',
    };
    expect((await client.send(edit, splitInput(0, [split]))).errors).toBeUndefined();
    expect((await client.send(replace, input(1, first))).errors).toBeUndefined();
    for (const fields of [{}, { expectedSplitCount: 0 }, { expectedSplitCount: 2 }]) {
      const result = await client.send(save, { input: { version: 2, ...fields } });
      expect(result.errors?.[0]?.extensions).toMatchObject({
        errorCode: 'planning.split_count_mismatch',
      });
    }
    expect(await client.send(jobsQuery, { id: orderId })).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { equipmentId: null } }, { node: { quantity: '10.000000' } }],
        },
      },
    });
    expect(await client.send(save, { input: { version: 2, expectedSplitCount: 1 } })).toMatchObject(
      {
        data: { planningCommitScheduleChanges: { version: 3, changes: [] } },
      },
    );
    expect(await client.send(jobsQuery, { id: orderId })).toMatchObject({
      data: {
        planningJobOrders: {
          edges: expect.arrayContaining([
            expect.objectContaining({
              node: expect.objectContaining({
                id: first.jobOrderId,
                equipmentId: first.equipmentId,
              }),
            }),
            expect.objectContaining({
              node: expect.objectContaining({ id: split.newJobOrderId, quantity: '1.250000' }),
            }),
          ]),
        },
      },
    });
  });
  it('TC6 skips a machine closure when shortening the placed source of a split', async () => {
    const { client, first, orderId } = await plan();
    const closure = await client.send(
      `mutation($input:CoreCreateCalendarDeviationInput!){coreCreateCalendarDeviation(input:$input){id}}`,
      {
        input: {
          equipmentIds: [first.equipmentId],
          kind: 'nonWorking',
          startsLocal: '2030-01-07T07:02',
          endsLocal: '2030-01-07T07:12',
          reason: 'Saw maintenance',
        },
      },
    );
    expect(closure.errors).toBeUndefined();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    const checkSource = async (plannedRunS: number, endAt: string) => {
      expect(await client.send(jobsQuery, { id: orderId })).toMatchObject({
        data: {
          planningJobOrders: {
            edges: expect.arrayContaining([
              expect.objectContaining({
                node: expect.objectContaining({ id: first.jobOrderId, plannedRunS, endAt }),
              }),
            ]),
          },
        },
      });
    };
    await checkSource(600, '2030-01-07T07:20:00.000Z');
    const split = {
      jobOrderId: first.jobOrderId,
      newJobOrderId: randomUUID(),
      baseVersion: 2,
      quantity: '4',
    };
    expect((await client.send(edit, splitInput(2, [split]))).errors).toBeUndefined();
    const table = `{planningJobOrders(productionOrderId:"${orderId}",withMyDraft:true,first:10){
      edges{node{id draftSplitQuantity quantity equipmentId setupStartAt endAt}}}}`;
    expect(await client.send(table)).toMatchObject({
      data: {
        planningJobOrders: {
          edges: expect.arrayContaining([
            {
              node: {
                id: first.jobOrderId,
                draftSplitQuantity: '4.000000',
                quantity: '10.000000',
                equipmentId: first.equipmentId,
                setupStartAt: '2030-01-07T07:00:00.000Z',
                endAt: '2030-01-07T07:20:00.000Z',
              },
            },
          ]),
        },
      },
    });
    expect(
      (await client.send(save, { input: { version: 3, expectedSplitCount: 1 } })).errors,
    ).toBeUndefined();
    await checkSource(360, '2030-01-07T07:16:00.000Z');
  });
  it('TC6 shortens the source at frozen rates and places the new job with current rates and a full setup', async () => {
    const { client, first, orderId, plant, create } = await plan({ retoolSeconds: 120 });
    await create('CreateCalendarVersion', {
      effectiveFrom: '2030-01-07',
      weeksJson: JSON.stringify([
        [
          {
            isoWeekday: 1,
            start: '06:00',
            end: '16:00',
            breaks: [{ start: '07:04', end: '07:14' }],
          },
        ],
      ]),
    });
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Change machine rate after placement',
      },
      (tx) =>
        tx.query(
          `update core.operation_equipment set cycle_time_entry_value=30,cycle_time_entry_unit='SECOND' where equipment_id=$1`,
          [first.equipmentId],
        ),
    );
    const split = {
      jobOrderId: first.jobOrderId,
      baseVersion: 2,
      newJobOrderId: randomUUID(),
      quantity: '3.125001',
    };
    expect((await client.send(edit, splitInput(2, [split]))).errors).toBeUndefined();
    const jobs = async () =>
      (
        await client.send<{
          planningJobOrders: { edges: { node: { id: string; displayNumber: string } }[] };
        }>(jobsQuery, { id: orderId })
      ).data?.planningJobOrders.edges.map((edge) => edge.node);
    const before = await jobs();
    expect(before).toHaveLength(2);
    expect(before?.[0]).toMatchObject({
      quantity: '10.000000',
      plannedRunS: 600,
      plannedSetupS: 120,
      endAt: '2030-01-07T07:22:00.000Z',
    });
    expect(await client.send(save, { input: { version: 3, expectedSplitCount: 1 } })).toMatchObject(
      {
        data: { planningCommitScheduleChanges: { version: 4 } },
      },
    );
    const after = await jobs();
    expect(after).toHaveLength(3);
    expect(after?.find((row) => row.id === first.jobOrderId)).toMatchObject({
      quantity: '6.874999',
      version: 3,
      plannedRunS: 420,
      plannedSetupS: 120,
      endAt: '2030-01-07T07:19:00.000Z',
      operationStatus: 'registered',
    });
    expect(after?.find((row) => row.id === split.newJobOrderId)).toMatchObject({
      quantity: '3.125001',
      displayNumber: `${before?.[0]?.displayNumber}.2`,
      version: 1,
      equipmentId: null,
      plannedSetupS: null,
    });
    const events = await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Read committed split',
      },
      (tx) =>
        tx.query(
          `select data from core.event where scope_id=$1 and event='planning.job_order.split'`,
          [plant],
        ),
    );
    expect(events.rows).toMatchObject([
      {
        data: {
          newJobOrderId: split.newJobOrderId,
          quantity: '3.125001',
          remainingQuantity: '6.874999',
        },
      },
    ]);
    expect(
      (
        await client.send(
          replace,
          input(4, {
            ...first,
            jobOrderId: split.newJobOrderId,
            setupStartAt: '2030-01-07T07:19:00.000Z',
          }),
        )
      ).errors,
    ).toBeUndefined();
    expect((await client.send(save, { input: { version: 5 } })).errors).toBeUndefined();
    expect((await jobs())?.find((row) => row.id === split.newJobOrderId)).toMatchObject({
      plannedSetupS: 120,
      plannedRunS: 120,
      operationStatus: 'planned',
    });
  });
  it('DR2 checks the unplaced sibling against a placed successor before committing the split', async () => {
    const { client, first, second, orderId } = await plan();
    expect((await client.send(replace, input(0, first, second))).errors).toBeUndefined();
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    const split = {
      jobOrderId: first.jobOrderId,
      baseVersion: 2,
      newJobOrderId: randomUUID(),
      quantity: '1',
    };
    expect((await client.send(edit, splitInput(2, [split]))).errors).toBeUndefined();
    const refusal = (await client.send(save, { input: { version: 3, expectedSplitCount: 1 } }))
      .errors?.[0]?.extensions;
    expect(refusal).toMatchObject({
      errorCode: 'planning.confirm_conflicts',
      details: {
        conflicts: [
          { kind: 'PRECEDENCE', jobOrderId: first.jobOrderId, otherId: second.jobOrderId },
        ],
      },
    });
    expect(await client.send(jobsQuery, { id: orderId })).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { quantity: '10.000000', version: 2 } }, { node: { version: 2 } }],
        },
      },
    });
    if (!refusal) throw new Error('Expected precedence conflict');
    const { review } = refusal.details as { review: string };
    expect(
      (
        await client.send(save, {
          input: { version: 3, expectedSplitCount: 1, review, reason: 'Plan the new job next' },
        })
      ).errors,
    ).toBeUndefined();
    expect(await client.send(`{planningMyDraft{${splitFields}}}`)).toMatchObject({
      data: { planningMyDraft: { version: 4, splits: [] } },
    });
  });
  it('DR2 refuses duplicate IDs, a simultaneous move and invalid split quantities without editing the draft', async () => {
    const { client, first, second } = await plan();
    const split = {
      jobOrderId: first.jobOrderId,
      baseVersion: 1,
      newJobOrderId: randomUUID(),
      quantity: '1',
    };
    for (const request of [
      splitInput(0, [split], first),
      splitInput(0, [
        split,
        {
          ...split,
          jobOrderId: second.jobOrderId,
          newJobOrderId: split.newJobOrderId.toUpperCase(),
        },
      ]),
      splitInput(0, [{ ...split, newJobOrderId: first.jobOrderId }]),
      ...['0', '-1', '1.0000001', '1e-1', 1].map((quantity) =>
        splitInput(0, [{ ...split, quantity }]),
      ),
    ])
      expect((await client.send(edit, request)).errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
      });
    for (const quantity of ['10', '10.000001']) {
      expect(
        (await client.send(edit, splitInput(0, [{ ...split, quantity }]))).errors?.[0]?.extensions,
      ).toMatchObject({ errorCode: 'planning.job_order.invalid_quantity' });
    }
    expect(
      (await client.send(edit, splitInput(0, [{ ...split, newJobOrderId: second.jobOrderId }])))
        .errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.job_order.id_taken' });
    expect((await client.send(edit, splitInput(0, [split]))).errors).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1, expectedSplitCount: 1 } })).errors,
    ).toBeUndefined();
    expect(await client.send(`{planningMyDraft{${splitFields}}}`)).toMatchObject({
      data: { planningMyDraft: { version: 2, splits: [] } },
    });
  });
  it('DR2 rejects a locked split and refuses Save if the operation locks after drafting', async () => {
    const { client, first, operationId } = await plan();
    const request = splitInput(0, [
      { jobOrderId: first.jobOrderId, baseVersion: 1, newJobOrderId: randomUUID(), quantity: '1' },
    ]);
    expect((await client.send(setLock, lockInput(operationId))).errors).toBeUndefined();
    expect((await client.send(edit, request)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.job_order.pinned',
    });
    expect((await client.send(setLock, lockInput(operationId, false, 2))).errors).toBeUndefined();
    expect((await client.send(edit, request)).errors).toBeUndefined();
    expect((await client.send(setLock, lockInput(operationId, true, 3))).errors).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1, expectedSplitCount: 1 } })).errors?.[0]
        ?.extensions,
    ).toMatchObject({
      errorCode: 'planning.schedule_conflict',
      details: { conflicts: [{ jobOrderId: first.jobOrderId, reason: 'STALE' }] },
    });
  });
  it('DR6 refuses a split after the job starts and keeps the other move uncommitted', async () => {
    const { client, first, second, orderId } = await plan();
    const split = {
      jobOrderId: first.jobOrderId,
      baseVersion: 1,
      newJobOrderId: randomUUID(),
      quantity: '1',
    };
    expect((await client.send(edit, splitInput(0, [split], second))).errors).toBeUndefined();
    await withClient({ connectionString: db.ownerUrl }, async (tx) => {
      await tx.query('set role nm_mod_planning');
      await tx.query("update planning.job_order set status='active' where id=$1", [
        first.jobOrderId,
      ]);
    });
    expect(
      (await client.send(save, { input: { version: 1, expectedSplitCount: 1 } })).errors?.[0]
        ?.extensions,
    ).toMatchObject({
      errorCode: 'planning.schedule_conflict',
      details: { conflicts: [{ jobOrderId: first.jobOrderId, reason: 'STARTED' }] },
    });
    expect(await client.send(jobsQuery, { id: orderId })).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { quantity: '10.000000' } }, { node: { version: 1, equipmentId: null } }],
        },
      },
    });
  });

  // Override the database clock only in this suite's disposable database.
  const clock = (time?: '07:00' | '07:01') =>
    queryAsCore(
      db.ownerUrl,
      `create or replace function core.clock_now() returns timestamptz language sql stable
       as $$ select ${time ? `timestamptz '2030-01-07T${time}Z'` : 'now()'} $$`,
    );

  it('refuses changing or clearing the tool after the draft start passes', async () => {
    const { client, first, assignTool } = await plan();
    const { toolId } = await assignTool(8);
    const other = await assignTool(4);
    expect((await client.send(replace, input(0, { ...first, toolId }))).errors).toBeUndefined();
    try {
      await clock('07:01');
      for (const choice of [other.toolId, null]) {
        expect(await client.send(replace, input(1, { ...first, toolId: choice }))).toMatchObject({
          errors: [
            {
              extensions: {
                errorCode: 'planning.job_order.past',
                details: { jobOrderId: first.jobOrderId },
              },
            },
          ],
        });
      }
      expect((await client.send(replace, input(1, first))).errors).toBeUndefined();
      expect((await client.send('{planningMyDraft{version changes{toolId}}}')).data).toEqual({
        planningMyDraft: { version: 2, changes: [{ toolId }] },
      });
    } finally {
      await clock();
    }
  });
  it('#1205 accepts the original pre-shift request after the adjusted start passes', async () => {
    const { client, first, operationId } = await plan();
    const request = { ...first, setupStartAt: '2030-01-07T05:30:00.000Z' };
    const adjusted = { ...first, setupStartAt: '2030-01-07T06:00:00.000Z' };
    expect(await client.send(replace, input(0, request))).toMatchObject({
      data: { planningReplaceDraft: { version: 1, changes: [adjusted] } },
    });
    try {
      await clock('07:00');
      const resent = await client.send(replace, input(1, request));
      expect(resent.errors).toBeUndefined();
      expect(resent).toMatchObject({
        data: { planningReplaceDraft: { version: 2, changes: [adjusted] } },
      });
      expect((await client.send(setLock, lockInput(operationId))).errors).toBeUndefined();
      expect(await client.send(replace, input(2, request))).toMatchObject({
        data: { planningReplaceDraft: { changes: [{ ...adjusted, status: 'STALE' }] } },
      });
    } finally {
      await clock();
    }
  });

  it('#1205 refuses a different elapsed start when the shift changes under a draft', async () => {
    const { client, first, create } = await plan();
    const move = { ...first, setupStartAt: '2030-01-07T06:00:00.000Z' };
    expect(await client.send(replace, input(0, move))).toMatchObject({
      data: { planningReplaceDraft: { version: 1, changes: [move] } },
    });
    await create('CreateCalendarVersion', {
      effectiveFrom: '2030-01-07',
      weeksJson: JSON.stringify([[{ isoWeekday: 1, start: '06:30', end: '16:00', breaks: [] }]]),
    });
    try {
      await clock('07:00');
      expect((await client.send(replace, input(1, move))).errors?.[0]?.extensions).toMatchObject({
        errorCode: 'planning.job_order.past',
        details: { jobOrderId: first.jobOrderId },
      });
      expect(await client.send(read)).toMatchObject({
        data: { planningMyDraft: { version: 1, changes: [move] } },
      });
    } finally {
      await clock();
    }
  });

  it('ADR0089 refuses new past moves but lets a start pass in the draft and be confirmed at Save', async () => {
    const { client, first, second } = await plan();
    try {
      await clock('07:00');
      const past = { ...first, setupStartAt: '2030-01-07T06:59:59.999Z' };
      const refused = {
        errorCode: 'planning.job_order.past',
        details: { jobOrderId: first.jobOrderId },
      };
      expect((await client.send(replace, input(0, past))).errors?.[0]?.extensions).toMatchObject(
        refused,
      );
      expect(await client.send(replace, input(0, first))).toMatchObject({
        data: { planningReplaceDraft: { version: 1, changes: [first] } },
      });
      await clock('07:01');
      expect((await client.send(replace, input(1, past))).errors?.[0]?.extensions).toMatchObject(
        refused,
      );
      expect(await client.send(replace, input(1, first, second))).toMatchObject({
        data: {
          planningReplaceDraft: {
            version: 2,
            changes: expect.arrayContaining([
              expect.objectContaining(first),
              expect.objectContaining(second),
            ]),
          },
        },
      });
      // Only the module role can change a released job's quantity.
      await withClient({ connectionString: db.ownerUrl }, async (tx) => {
        await tx.query('set role nm_mod_planning');
        await tx.query('update planning.job_order set quantity=quantity+1 where id=$1', [
          first.jobOrderId,
        ]);
      });
      expect(await client.send(read)).toMatchObject({
        data: {
          planningMyDraft: {
            changes: expect.arrayContaining([
              expect.objectContaining({ ...first, status: 'STALE' }),
            ]),
          },
        },
      });
      const reapplied = { ...first, baseVersion: 2 };
      expect(await client.send(replace, input(2, reapplied, second))).toMatchObject({
        data: {
          planningReplaceDraft: {
            version: 3,
            changes: expect.arrayContaining([
              expect.objectContaining({ ...reapplied, status: 'OK', plannedRunS: 660 }),
            ]),
          },
        },
      });
      const refusal = (await client.send(save, { input: { version: 3 } })).errors?.[0]?.extensions;
      expect(refusal).toMatchObject({
        errorCode: 'planning.confirm_conflicts',
        details: {
          conflicts: expect.arrayContaining([
            expect.objectContaining({ kind: 'PAST', jobOrderId: first.jobOrderId }),
          ]),
        },
      });
      if (!refusal) throw new Error('Expected schedule conflicts');
      const { review } = refusal.details as { review: string };
      expect(
        await client.send(save, { input: { version: 3, review, reason: 'Confirm elapsed setup' } }),
      ).toMatchObject({
        data: { planningCommitScheduleChanges: { changes: [] } },
      });
    } finally {
      await clock();
    }
  });

  it('#93 only shows a current plant holder to planners with lock access', async () => {
    const { client, viewer, first, orderId, plant, sibling, slug } = await plan({ plants: 2 });
    if (!sibling) throw new Error('Missing sibling plant');
    const user = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read', 'planning.jobOrder:lock'] },
      {
        scopeId: sibling,
        permissions: ['planning.productionOrder:read', 'planning.jobOrder:lock'],
      },
    ]);
    const holder = gqlClient(await app.app.getUrl(), {
      headers: { authorization: user.authorization, 'x-northmes-plant': slug },
    });
    expect((await holder.send(replace, input(0, first))).errors).toBeUndefined();
    const jobs = `query($id:ID!){planningJobOrders(productionOrderId:$id,first:2){edges{node{softLock{holderName takenAt}}}}}`;
    const check = async (reader: typeof client, holderName: string | null) => {
      const edge = { node: { softLock: { holderName, takenAt: expect.any(String) } } };
      expect(await reader.send(jobs, { id: orderId })).toMatchObject({
        data: { planningJobOrders: { edges: [edge, edge] } },
      });
    };
    await check(viewer, null);
    const siblingReader = gqlClient(await app.app.getUrl(), {
      headers: await signInAt(app.app, db.ownerUrl, sibling),
    });
    expect(await siblingReader.send(jobs, { id: orderId })).toMatchObject({
      data: { planningJobOrders: { edges: [] } },
    });
    await check(client, user.username);
    await withClient({ connectionString: db.authUrl }, async (auth) => {
      await auth.query('update auth.user set name=email where id=$1', [user.userId]);
      await check(client, null);
      await auth.query('update auth.user set name=$2 where id=$1', [user.userId, '  ']);
      await check(client, null);
      await auth.query('update auth.user set name=$2, banned=true where id=$1', [
        user.userId,
        'Planner A',
      ]);
      await check(client, null);
      await auth.query('update auth.user set banned=false where id=$1', [user.userId]);
    });
    await check(client, 'Planner A');
    await queryAsCore(
      db.ownerUrl,
      'delete from core.role_assignment where user_id=$1 and scope_id=$2',
      [user.userId, plant],
    );
    await check(client, null);
    await queryAsCore(
      db.ownerUrl,
      'update core.role_assignment set scope_id=company_id where user_id=$1 and scope_id=$2',
      [user.userId, sibling],
    );
    await check(client, 'Planner A');
  });

  it('#1158 requires both lock and order read at the operation plant', async () => {
    const { client, viewer, plant, slug, operationId } = await plan();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.jobOrder:lock'] },
    ]);
    const blind = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    for (const denied of [viewer, blind]) {
      expect(
        (await denied.send(setLock, lockInput(operationId))).errors?.[0]?.extensions,
      ).toMatchObject({ errorCode: 'core.forbidden' });
    }
    expect(
      (await (await setup()).client.send(setLock, lockInput(operationId))).errors?.[0]?.extensions,
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(await client.send(setLock, lockInput(operationId))).toMatchObject({
      data: { planningSetOperationLocked: { id: operationId, version: 2, isLocked: true } },
    });
  });
  it('#1158 protects the entire reserved order from another planner until expiry', async () => {
    const { client, planner, second, operationId, plant } = await plan();
    const other = await planner();
    expect((await client.send(replace, input(0, second))).errors).toBeUndefined();
    expect(
      (await other.send(setLock, lockInput(operationId))).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.order_locked' });
    expect((await client.send(setLock, lockInput(operationId))).errors).toBeUndefined();
    expect(
      (await other.send(setLock, lockInput(operationId, false, 2))).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.order_locked' });
    await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Expire reservation',
      },
      (tx) =>
        tx.query(
          `update planning.soft_lock set taken_at=now()-interval '2 hours', expires_at=now()-interval '1 hour' where scope_id=$1`,
          [plant],
        ),
    );
    expect(await other.send(setLock, lockInput(operationId, false, 2))).toMatchObject({
      data: { planningSetOperationLocked: { version: 3, isLocked: false } },
    });
  });
  it("#1158 allows only one winner when a hard lock races another planner's first move", async () => {
    const { client, planner, operationId, orderId, first, plant } = await plan();
    const other = await planner();
    const { pending } = await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Queue both writers',
      },
      async (tx) => {
        await tx.query(
          'select revision from planning.plant_plan_state where scope_id=$1 for update',
          [plant],
        );
        const pending = Promise.all([
          client.send(setLock, lockInput(operationId)),
          other.send(replace, input(0, first)),
        ]);
        // The second writer can wait on the first writer or directly on the fixture.
        const deadline = Date.now() + 5000;
        while (true) {
          const waiting = await tx.query(`select pid from pg_stat_activity
            where datname=current_database() and cardinality(pg_blocking_pids(pid))>0`);
          if (waiting.rowCount === 2) break;
          if (Date.now() > deadline) throw new Error('Both writers did not reach the plant lock');
          await tx.query('select pg_stat_clear_snapshot()');
        }
        return { pending };
      },
    );
    const [lock, move] = await pending;
    const locked = !lock.errors;
    if (locked) {
      expect(move.errors?.[0]?.extensions).toMatchObject({
        errorCode: 'planning.job_order.pinned',
      });
    } else {
      expect(lock.errors?.[0]?.extensions).toMatchObject({ errorCode: 'planning.order_locked' });
      expect(move.errors).toBeUndefined();
    }
    expect(await other.send(read)).toMatchObject({
      data: {
        planningMyDraft: locked
          ? { version: 0, changes: [] }
          : {
              version: 1,
              changes: [{ ...first, status: 'OK' }],
            },
      },
    });
    expect(
      await other.send(
        `query($id:ID!){planningJobOrders(productionOrderId:$id,first:1){
      edges{node{id operation{version isLocked} softLock{mine}}}
    }}`,
        { id: orderId },
      ),
    ).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [
            {
              node: {
                id: first.jobOrderId,
                operation: { version: locked ? 2 : 1, isLocked: locked },
                softLock: locked ? null : { mine: true },
              },
            },
          ],
        },
      },
    });
  });
  it('#1158 serializes competing hard locks and publishes only committed changes', async () => {
    const { client, planner, operationId, orderId, first, plant } = await plan();
    const other = await planner();
    const results = await Promise.all(
      [client, other].map((c) => c.send(setLock, lockInput(operationId))),
    );
    expect(results.filter((r) => !r.errors)).toHaveLength(1);
    expect(results.find((r) => r.errors)?.errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.version_conflict',
    });
    expect(await client.send(setLock, lockInput(operationId, true, 2))).toMatchObject({
      data: { planningSetOperationLocked: { version: 2, isLocked: true } },
    });
    expect(await client.send(setLock, lockInput(operationId, false, 2))).toMatchObject({
      data: { planningSetOperationLocked: { version: 3, isLocked: false } },
    });
    const events = await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Read committed events',
      },
      (tx) =>
        tx.query(
          `select event,entity_id,entity_version,data from core.event
           where scope_id=$1 and (event='planning.job_order.lock_changed'
             or (event='planning.plan.revised' and data->'changedJobOrderIds' @> to_jsonb($2::uuid)))
           order by seq`,
          [plant, first.jobOrderId],
        ),
    );
    const change = (locked: boolean, operationVersion: number) => ({
      event: 'planning.job_order.lock_changed',
      entity_id: first.jobOrderId,
      entity_version: '1',
      data: { productionOrderId: orderId, operationId, operationVersion, locked },
    });
    expect(events.rows.filter((e) => e.event === 'planning.job_order.lock_changed')).toEqual([
      change(true, 2),
      change(false, 3),
    ]);
    expect(
      events.rows.filter((e) => e.event === 'planning.plan.revised').map((e) => e.entity_version),
    ).toEqual(['3', '4']);
  });
  it('#1158 blocks new and pending moves until unlock, then saves the original draft', async () => {
    const { client, first, operationId } = await plan();
    expect((await client.send(setLock, lockInput(operationId))).errors).toBeUndefined();
    expect((await client.send(replace, input(0, first))).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.job_order.pinned',
    });
    expect((await client.send(setLock, lockInput(operationId, false, 2))).errors).toBeUndefined();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    expect((await client.send(setLock, lockInput(operationId, true, 3))).errors).toBeUndefined();
    expect(await client.send(conflicts)).toMatchObject({
      data: {
        planningMyDraft: {
          changes: [{ status: 'STALE', operationLocked: true, changedByName: null }],
        },
      },
    });
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.schedule_conflict' });
    expect((await client.send(setLock, lockInput(operationId, false, 4))).errors).toBeUndefined();
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 1, changes: [{ ...first, status: 'OK' }] } },
    });
    expect(await client.send(save, { input: { version: 1 } })).toMatchObject({
      data: { planningCommitScheduleChanges: { changes: [] } },
    });
    expect((await client.send(setLock, lockInput(operationId, true, 6))).errors).toBeUndefined();
    expect(
      await client.send(`{planningBoard(from:"2030-01-07T06:00:00Z",to:"2030-01-07T09:00:00Z"){
      id version setupStartAt frozenRates{cycleSeconds} operation{id version isLocked}
    }}`),
    ).toMatchObject({
      data: {
        planningBoard: [
          {
            id: first.jobOrderId,
            version: 2,
            setupStartAt: first.setupStartAt,
            frozenRates: { cycleSeconds: 60 },
            operation: { id: operationId, version: 7, isLocked: true },
          },
        ],
      },
    });
  });
  it('ADR0091 applies only my opted-in placement before the machine filter and cursor', async () => {
    const { client, planner, viewer, first, second } = await plan();
    expect((await client.send(replace, input(0, second))).errors).toBeUndefined();
    const page = `query($after:String,$machine:ID){
      planningJobOrders(withMyDraft:true,first:1,after:$after,equipmentId:$machine,orderBy:[{field:EQUIPMENT},{field:START}]){
        totalCount pageInfo{endCursor} edges{node{id equipmentId setupStartAt endAt draftStatus
          productionOrder{lateFacts{plannedEndAt delayS}}}}
      }
    }`;
    expect((await viewer.send(page)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.forbidden',
    });
    const other = await planner();
    expect(
      await client.send(`{
      jobs:planningJobOrders(withMyDraft:true,search:"Ack",equipmentIds:["${second.equipmentId}"]){
        totalCount edges{node{id}}
      }
      machines:planningJobOrderFacets(field:"equipment",withMyDraft:true,search:"Ack"){value count}
    }`),
    ).toMatchObject({
      data: {
        jobs: { totalCount: 1, edges: [{ node: { id: second.jobOrderId } }] },
        machines: expect.arrayContaining([
          { value: 'none', count: 1 },
          { value: second.equipmentId, count: 1 },
        ]),
      },
    });
    const byEnd = `{planningJobOrders(withMyDraft:true,orderBy:[{field:END}]){
      edges{node{id}}}}`;
    expect(await client.send(byEnd)).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { id: second.jobOrderId } }, { node: { id: first.jobOrderId } }],
        },
      },
    });
    expect(await other.send(byEnd)).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { id: first.jobOrderId } }, { node: { id: second.jobOrderId } }],
        },
      },
    });
    const counts = `{planningJobOrderFacets(field:"equipment",withMyDraft:true){value count}}`;
    expect(await client.send(counts)).toMatchObject({
      data: {
        planningJobOrderFacets: expect.arrayContaining([
          { value: 'none', count: 1 },
          { value: second.equipmentId, count: 1 },
        ]),
      },
    });
    expect(await other.send(counts)).toMatchObject({
      data: { planningJobOrderFacets: [{ value: 'none', count: 2 }] },
    });
    expect(await other.send(page, { machine: second.equipmentId })).toMatchObject({
      data: { planningJobOrders: { totalCount: 0, edges: [] } },
    });
    expect(
      await client.send(
        `{planningJobOrders(equipmentId:"none"){totalCount edges{node{draftStatus equipmentId}}}}`,
      ),
    ).toMatchObject({
      data: {
        planningJobOrders: {
          totalCount: 2,
          edges: [
            { node: { draftStatus: null, equipmentId: null } },
            { node: { draftStatus: null, equipmentId: null } },
          ],
        },
      },
    });
    const placed = {
      node: {
        id: second.jobOrderId,
        equipmentId: second.equipmentId,
        setupStartAt: second.setupStartAt,
        endAt: '2030-01-07T08:10:00.000Z',
        draftStatus: 'OK',
        productionOrder: { lateFacts: { plannedEndAt: null, delayS: null } },
      },
    };
    expect(await client.send(page, { machine: second.equipmentId })).toMatchObject({
      data: { planningJobOrders: { totalCount: 1, edges: [placed] } },
    });
    expect(await client.send(page, { machine: 'none' })).toMatchObject({
      data: {
        planningJobOrders: {
          totalCount: 1,
          edges: [{ node: { id: first.jobOrderId, draftStatus: null, equipmentId: null } }],
        },
      },
    });
    const start = await client.send<{ planningJobOrders: { pageInfo: { endCursor: string } } }>(
      page,
    );
    expect(start).toMatchObject({
      data: { planningJobOrders: { totalCount: 2, edges: [placed] } },
    });
    expect(
      await client.send(page, { after: start.data?.planningJobOrders.pageInfo.endCursor }),
    ).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { id: first.jobOrderId, draftStatus: null, equipmentId: null } }],
        },
      },
    });
  });
  it('ADR0091 keeps the saved order end when a private move crosses the deadline', async () => {
    const { client, first, second } = await plan();
    expect((await client.send(replace, input(0, first, second))).errors).toBeUndefined();
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    const later = { ...second, baseVersion: 2, setupStartAt: '2030-01-14T08:00:00.000Z' };
    expect((await client.send(replace, input(2, later))).errors).toBeUndefined();
    const result = await client.send(`{
      planningJobOrders(withMyDraft:true,late:false,orderBy:[{field:PLANNED_END}]){
        totalCount edges{node{endAt draftStatus productionOrder{lateFacts{plannedEndAt delayS}}}}
      }
    }`);
    const savedEnd = '2030-01-07T08:10:00.000Z';
    expect(result).toMatchObject({
      data: {
        planningJobOrders: {
          totalCount: 2,
          edges: [
            { node: { draftStatus: null, endAt: '2030-01-07T07:10:00.000Z' } },
            {
              node: {
                draftStatus: 'OK',
                endAt: '2030-01-14T08:10:00.000Z',
                productionOrder: { lateFacts: { plannedEndAt: savedEnd, delayS: 0 } },
              },
            },
          ],
        },
      },
    });
  });
  it('refuses a transfer that waited for the plant revision past expiry', async () => {
    const { client, planner, first, orderId, plant } = await plan();
    const other = await planner();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const transfer = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      async (tx) => {
        await tx.query(
          'select revision from planning.plant_plan_state where scope_id=$1 for update',
          [plant],
        );
        const { rows } = await tx.query<{ id: string; holder_user_id: string }>(
          'select id,holder_user_id from planning.soft_lock where production_order_id=$1',
          [orderId],
        );
        const pending = other.send(
          `mutation($input:PlanningBreakSoftLockInput!){planningBreakSoftLock(input:$input){version}}`,
          {
            input: {
              version: 0,
              productionOrderId: orderId,
              expectedHolderId: rows[0]?.holder_user_id,
              expectedReservationId: rows[0]?.id,
              reason: 'Urgent repair',
            },
          },
        );
        // Expire the reservation only once the other transaction has reached the lock.
        const deadline = Date.now() + 3000;
        while (
          !(
            await tx.query(`select 1 from pg_stat_activity where datname=current_database()
          and pg_backend_pid()=any(pg_blocking_pids(pid))`)
          ).rowCount
        ) {
          if (Date.now() > deadline) throw new Error('Transfer did not reach plant lock');
          await tx.query('select pg_stat_clear_snapshot()');
        }
        await tx.query(
          'update planning.soft_lock set expires_at=clock_timestamp() where production_order_id=$1',
          [orderId],
        );
        return { pending };
      },
    );
    expect((await transfer.pending).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.lock_changed',
    });
    expect(await client.send(reservations)).toMatchObject({
      data: {
        planningMyDraft: {
          changes: [{ status: 'LOCK_LOST', heldByOther: false, holderIsMe: true }],
        },
      },
    });
    expect((await other.send(replace, input(0, first))).errors).toBeUndefined();
  });

  it('keeps a draft current across a version bump until planning fields change', async () => {
    const { client, first } = await plan();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    await withClient({ connectionString: db.ownerUrl }, async (tx) => {
      await tx.query('set role nm_mod_planning');
      const update = await tx.query(
        'update planning.job_order set quantity=quantity where id=$1 returning version',
        [first.jobOrderId],
      );
      expect(update.rows).toEqual([{ version: 2 }]);
      expect(await client.send(read)).toMatchObject({
        data: { planningMyDraft: { changes: [{ status: 'OK' }] } },
      });
      expect((await client.send(replace, input(1, first))).errors).toBeUndefined();
      await tx.query('update planning.job_order set quantity=quantity+1 where id=$1', [
        first.jobOrderId,
      ]);
      expect(await client.send(read)).toMatchObject({
        data: { planningMyDraft: { changes: [{ status: 'STALE' }] } },
      });
      expect(
        await client.send(
          `{planningJobOrders(withMyDraft:true,first:1){edges{node{draftStatus setupStartAt}}}}`,
        ),
      ).toMatchObject({
        data: {
          planningJobOrders: {
            edges: [{ node: { draftStatus: 'STALE', setupStartAt: first.setupStartAt } }],
          },
        },
      });
    });
  });

  it('keeps the active reservation of a retained stale move during another edit', async () => {
    const { client, first, second, planner, release } = await plan();
    const next = await release();
    const other = await planner();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    await withClient({ connectionString: db.ownerUrl }, async (tx) => {
      await tx.query('set role nm_mod_planning');
      await tx.query('update planning.job_order set quantity=quantity+1 where id=$1', [
        first.jobOrderId,
      ]);
    });
    expect((await client.send(replace, input(1, first, next.first))).errors).toBeUndefined();
    expect((await other.send(replace, input(0, second))).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.order_locked',
    });
    expect(
      (await client.send(save, { input: { version: 2 } })).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.schedule_conflict' });
    expect((await client.send(replace, input(2, next.first))).errors).toBeUndefined();
    expect((await other.send(replace, input(0, second))).errors).toBeUndefined();
  });

  async function reservation(client: Awaited<ReturnType<typeof setup>>['client'], id: string) {
    const result = await client.send<{
      planningJobOrders: {
        edges: {
          node: {
            softLock: {
              reservationId: string;
              holderId: string;
              takenAt: string;
              expiresAt: string;
            };
          };
        }[];
      };
    }>(
      `query($id:ID!){planningJobOrders(productionOrderId:$id,first:2){edges{node{softLock{reservationId holderId takenAt expiresAt}}}}}`,
      { id },
    );
    const lock = result.data?.planningJobOrders.edges[0]?.node.softLock;
    if (!lock) throw new Error('Missing reservation');
    return lock;
  }
  function expireReservation(plant: string, orderId: string) {
    return db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Expire reservation',
      },
      (tx) =>
        tx.query(
          `update planning.soft_lock set taken_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where production_order_id=$1`,
          [orderId],
        ),
    );
  }
  it('extends an unchanged move with an unavailable tool only while the order is free or mine', async () => {
    const { client, first, planner, plant, orderId, assignTool } = await plan();
    const other = await planner();
    const { toolId, remove } = await assignTool(8);
    const move = { ...first, toolId };
    expect((await client.send(replace, input(0, move))).errors).toBeUndefined();
    const original = await reservation(other, orderId);
    expect((await remove()).errors).toBeUndefined();
    expect((await client.send(replace, input(1, move))).errors).toBeUndefined();
    const renewed = await reservation(other, orderId);
    expect(renewed.reservationId).toBe(original.reservationId);
    expect(Date.parse(renewed.expiresAt)).toBeGreaterThan(Date.parse(original.expiresAt));

    await expireReservation(plant, orderId);
    expect(await client.send(replace, input(2, move))).toMatchObject({
      data: {
        planningReplaceDraft: {
          changes: [{ status: 'OK', setupStartAt: first.setupStartAt, plannedRunS: 120 }],
        },
      },
    });
    expect((await reservation(other, orderId)).reservationId).not.toBe(original.reservationId);

    await expireReservation(plant, orderId);
    expect((await other.send(replace, input(0, first))).errors).toBeUndefined();
    const theirs = await reservation(client, orderId);
    expect(await client.send(replace, input(3, move))).toMatchObject({
      data: { planningReplaceDraft: { changes: [{ status: 'LOCK_LOST' }] } },
    });
    expect(await reservation(client, orderId)).toEqual(theirs);
  });
  it('rejects a stale transfer after the same planner reacquires the order', async () => {
    const { client, first, planner, plant, orderId } = await plan();
    const other = await planner();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const seen = await reservation(other, orderId);
    expect((await client.send(replace, input(1, first))).errors).toBeUndefined();
    const renewed = await reservation(other, orderId);
    expect(renewed.takenAt).toBe(seen.takenAt);
    expect(renewed.reservationId).toBe(seen.reservationId);
    expect(renewed.holderId).toBe(seen.holderId);
    await expireReservation(plant, orderId);
    expect((await client.send(replace, input(2, first))).errors).toBeUndefined();
    const reacquired = await reservation(other, orderId);
    expect(reacquired.reservationId).not.toBe(seen.reservationId);
    expect(Date.parse(reacquired.takenAt)).toBeGreaterThan(Date.parse(seen.takenAt));
    const reply = await other.send(
      `mutation($input:PlanningBreakSoftLockInput!){planningBreakSoftLock(input:$input){version}}`,
      {
        input: {
          version: 0,
          productionOrderId: orderId,
          expectedHolderId: seen.holderId,
          expectedReservationId: seen.reservationId,
          reason: 'Urgent repair',
        },
      },
    );
    expect(reply.errors?.[0]?.extensions).toMatchObject({ errorCode: 'planning.lock_changed' });
  });
  it('DR4 keeps a transferred split at the same decimal quantity while autosaving another order', async () => {
    const { client, planner, first, orderId, release } = await plan();
    const other = await planner();
    const next = await release();
    const split = {
      jobOrderId: first.jobOrderId,
      newJobOrderId: randomUUID(),
      baseVersion: 1,
      quantity: '1.25',
    };
    expect((await client.send(edit, splitInput(0, [split]))).errors).toBeUndefined();
    const seen = await reservation(other, orderId);
    const transfer = await other.send(
      `mutation($input:PlanningBreakSoftLockInput!){planningBreakSoftLock(input:$input){version}}`,
      {
        input: {
          version: 0,
          productionOrderId: orderId,
          expectedHolderId: seen.holderId,
          expectedReservationId: seen.reservationId,
          reason: 'Urgent repair',
        },
      },
    );
    expect(transfer.errors).toBeUndefined();
    const changed = splitInput(1, [{ ...split, quantity: '1.250001' }], next.first);
    expect((await client.send(edit, changed)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.order_locked',
    });
    expect((await client.send(edit, splitInput(1, [split], next.first))).errors).toBeUndefined();
    expect(
      await client.send(`{planningMyDraft{${splitFields} changes{jobOrderId status}}}`),
    ).toMatchObject({
      data: {
        planningMyDraft: {
          version: 2,
          splits: [
            {
              ...split,
              quantity: '1.250000',
              status: 'LOCK_LOST',
              holderIsMe: false,
              heldByOther: true,
            },
          ],
          changes: [{ jobOrderId: next.first.jobOrderId, status: 'OK' }],
        },
      },
    });
  });
  it('keeps a transferred move blocked while autosaving another order', async () => {
    const { client, planner, first, orderId, release } = await plan();
    const next = await release();
    const other = await planner();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const state = await client.send<{ planningMyDraft: { changes: { holderId: string }[] } }>(
      '{planningMyDraft{changes{holderId}}}',
    );
    const beforeTransfer = await reservation(other, orderId);
    const transfer = await other.send(
      `mutation($input:PlanningBreakSoftLockInput!){planningBreakSoftLock(input:$input){version}}`,
      {
        input: {
          version: 0,
          productionOrderId: orderId,
          expectedHolderId: state.data?.planningMyDraft.changes[0]?.holderId,
          expectedReservationId: beforeTransfer.reservationId,
          reason: 'Urgent repair',
        },
      },
    );
    expect(transfer.errors).toBeUndefined();
    const transferred = await reservation(client, orderId);
    expect(Date.parse(transferred.takenAt)).toBeGreaterThan(Date.parse(beforeTransfer.takenAt));
    const unrelated = await release();
    expect((await other.send(replace, input(1, unrelated.first))).errors).toBeUndefined();
    expect(await reservation(client, orderId)).toEqual(transferred);
    expect(await client.send(reservations)).toMatchObject({
      data: { planningMyDraft: { changes: [{ status: 'LOCK_LOST', heldByOther: true }] } },
    });
    expect((await other.send(save, { input: { version: 2 } })).errors).toBeUndefined();
    expect(await reservation(client, orderId)).toEqual(transferred);
    expect((await reservation(client, orderId)).holderId).not.toBe(
      state.data?.planningMyDraft.changes[0]?.holderId,
    );
    expect(
      (
        await client.send(
          replace,
          input(1, { ...first, setupStartAt: next.second.setupStartAt }, next.first),
        )
      ).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.order_locked' });
    expect(await client.send(replace, input(1, first, next.first))).toMatchObject({
      data: {
        planningReplaceDraft: {
          version: 2,
          changes: expect.arrayContaining([
            expect.objectContaining({ ...first, status: 'LOCK_LOST' }),
            expect.objectContaining({ ...next.first, status: 'OK' }),
          ]),
        },
      },
    });
    expect((await client.send(replace, input(2, next.first))).errors).toBeUndefined();
    expect((await other.send(replace, input(3, first))).errors).toBeUndefined();
  });
  it('permits one concurrent reservation and checks holder and reason before transfer', async () => {
    const { client, planner, viewer, first, orderId, plant, slug } = await plan();
    const clients = [client, await planner()];
    const replies = await Promise.all(clients.map((c) => c.send(replace, input(0, first))));
    expect(replies.filter((r) => r.errors)).toHaveLength(1);
    const [winner, other] = replies[0]?.errors ? clients.reverse() : clients;
    if (!winner || !other) throw new Error('Missing planner');
    const mutation = `mutation($input:PlanningBreakSoftLockInput!){planningBreakSoftLock(input:$input){version}}`;
    const state = await winner.send<{ planningMyDraft: { changes: { holderId: string }[] } }>(
      '{planningMyDraft{changes{holderId}}}',
    );
    const expectedHolderId = state.data?.planningMyDraft.changes[0]?.holderId;
    const orders = `query($id:ID!){planningJobOrders(productionOrderId:$id,first:2){edges{node{softLock{holderId mine expiresAt}}}}}`;
    const reserved = {
      node: {
        softLock: { holderId: expectedHolderId, mine: false, expiresAt: expect.any(String) },
      },
    };
    expect(await other.send(orders, { id: orderId })).toMatchObject({
      data: { planningJobOrders: { edges: [reserved, reserved] } },
    });
    const transfer = {
      productionOrderId: orderId,
      expectedHolderId,
      expectedReservationId: (await reservation(other, orderId)).reservationId,
      reason: 'Urgent repair',
      version: 0,
    };
    expect(
      (await viewer.send(mutation, { input: transfer })).errors?.[0]?.extensions,
    ).toMatchObject({ code: 'FORBIDDEN' });
    const required = [
      'planning.productionOrder:read',
      'planning.jobOrder:lock',
      'planning.jobOrder:breakLock',
    ];
    for (const missing of required) {
      const { authorization } = await signIn(app.app, db.ownerUrl, [
        { scopeId: plant, permissions: required.filter((key) => key !== missing) },
      ]);
      const limited = gqlClient(await app.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': slug },
      });
      expect(
        (await limited.send(mutation, { input: transfer })).errors?.[0]?.extensions,
        missing,
      ).toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(
      (await other.send(mutation, { input: { ...transfer, reason: ' ' } })).errors,
    ).toBeDefined();
    expect(
      (await other.send(mutation, { input: { ...transfer, expectedHolderId: randomUUID() } }))
        .errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.lock_changed' });
    expect(await other.send(mutation, { input: transfer })).toMatchObject({
      data: { planningBreakSoftLock: { version: 1 } },
    });
    expect(await winner.send(read)).toMatchObject({
      data: { planningMyDraft: { changes: [{ status: 'LOCK_LOST' }] } },
    });
    expect((await other.send(replace, input(1, first))).errors).toBeUndefined();
    expect(
      (await winner.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({
      errorCode: 'planning.schedule_conflict',
    });
    expect((await other.send(replace, input(2))).errors).toBeUndefined();
    expect(await winner.send(reservations)).toMatchObject({
      data: { planningMyDraft: { changes: [{ heldByOther: false, holderIsMe: false }] } },
    });
    expect((await winner.send(replace, input(1, first))).errors).toBeUndefined();
    expect(await winner.send(save, { input: { version: 2 } })).toMatchObject({
      data: { planningCommitScheduleChanges: { version: 3, changes: [] } },
    });
    const { rows } = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      (tx) => tx.query('select previous_holder_id,reason from planning.lock_transfer'),
    );
    expect(rows).toEqual([{ previous_holder_id: expectedHolderId, reason: transfer.reason }]);
  });
  it('refuses a reader and rejects malformed moves', async () => {
    const { client, viewer } = await setup();
    for (const answer of [await viewer.send(read), await viewer.send(replace, input(0))])
      expect(answer.errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 0, changes: [] } },
    });
    expect(await client.send(replace, input(0, { jobOrderId: randomUUID() }))).toMatchObject({
      errors: [
        {
          extensions: {
            code: 'BAD_USER_INPUT',
            errorCode: 'planning.draft.invalid_moves',
            fieldErrors: [{ path: ['moves'] }],
          },
        },
      ],
    });
  });
  it('keeps moves private, reserves the whole order, and releases it on discard', async () => {
    const { client, planner, first, second } = await plan();
    const other = await planner();
    expect(await client.send(replace, input(0, first))).toMatchObject({
      data: {
        planningReplaceDraft: {
          version: 1,
          changes: [
            {
              ...first,
              displayNumber: expect.stringMatching(/\.1$/),
              status: 'OK',
              endAt: '2030-01-07T07:10:00.000Z',
              plannedRunS: 600,
              plannedSetupS: 0,
            },
          ],
        },
      },
    });
    expect(await other.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 0, changes: [] } },
    });
    expect((await other.send(replace, input(0, second))).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.order_locked',
    });
    expect((await client.send(replace, input(0))).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.draft_stale',
    });
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 1, changes: [first] } },
    });
    expect(await client.send(replace, input(1))).toMatchObject({
      data: { planningReplaceDraft: { version: 2, changes: [] } },
    });
    expect(await other.send(replace, input(0, second))).toMatchObject({
      data: { planningReplaceDraft: { version: 1, changes: [second] } },
    });
  });
  it('#97 reports the order only when all changed jobs are placed outside the half-open range', async () => {
    const { client, viewer, first, second, orderId, assignTool } = await plan();
    const publish = () => query(db.appUrl, 'select * from core.publish_events(500)');
    await publish();
    const baseline = await viewer.send<{ planningBoardChanges: { cursor: string } }>(
      '{planningBoardChanges{cursor}}',
    );
    const after = baseline.data?.planningBoardChanges.cursor;
    async function check(from: string | null, to: string | null, outside: string[] | null) {
      const { result, statements } = await statementsDuring(app.app, () =>
        viewer.send(
          `query($after:ID!,$from:String,$to:String){
          planningBoardChanges(after:$after,from:$from,to:$to){changedJobOrderIds outsideProductionOrderIds}
        }`,
          { after, from, to },
        ),
      );
      expect(result).toMatchObject({
        data: {
          planningBoardChanges: {
            changedJobOrderIds: expect.arrayContaining([first.jobOrderId, second.jobOrderId]),
            outsideProductionOrderIds: outside,
          },
        },
      });
      // One reservation expansion, plus one placement read for both siblings when requested.
      expect(statements.filter((sql) => sql.includes('."job_order_detail"'))).toHaveLength(
        from ? 2 : 1,
      );
    }
    expect((await client.send(replace, input(0, first, second))).errors).toBeUndefined();
    await publish();
    const end = '2030-01-07T07:10:00Z';
    await check(end, second.setupStartAt, null);
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    await publish();
    await check(end, second.setupStartAt, [orderId]);
    await check('2030-01-07T08:10+01:00', '2030-01-07T03:00:00.000-05:00', [orderId]);
    await check('2030-01-07T07:09:59Z', second.setupStartAt, null);
    await check(end, '2030-01-07T08:00:01Z', null);
    await check(null, null, null);
    // The same poll also covers a tool change that can affect jobs anywhere.
    await assignTool(8);
    await publish();
    const latest = await client.send<{ planningBoardChanges: { cursor: string } }>(
      '{planningBoardChanges{cursor}}',
    );
    const cursor = latest.data?.planningBoardChanges.cursor;
    expect(cursor).toBeTruthy();
    expect(cursor).not.toBe(after);
    expect(
      await client.send(
        `query($after:ID!,$from:String!,$to:String!){
          planningBoardChanges(after:$after,from:$from,to:$to){cursor changedJobOrderIds outsideProductionOrderIds}
        }`,
        { after, from: end, to: second.setupStartAt },
      ),
    ).toMatchObject({
      data: {
        planningBoardChanges: { cursor, changedJobOrderIds: null, outsideProductionOrderIds: null },
      },
    });
  });

  it('refreshes sibling jobs on renewal without another take or release', async () => {
    const { client, viewer, first, second, plant } = await plan();
    const changes = `{planningBoardChanges{cursor}}`;
    const publish = () => query(db.appUrl, 'select * from core.publish_events(500)');
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    await publish();
    const before = await viewer.send<{ planningBoardChanges: { cursor: string } }>(changes);
    expect((await client.send(replace, input(1, first))).errors).toBeUndefined();
    await publish();
    expect(
      await viewer.send(
        `query($after:ID!){planningBoardChanges(after:$after){changedJobOrderIds}}`,
        { after: before.data?.planningBoardChanges.cursor },
      ),
    ).toMatchObject({
      data: {
        planningBoardChanges: {
          changedJobOrderIds: expect.arrayContaining([first.jobOrderId, second.jobOrderId]),
        },
      },
    });
    expect((await client.send(replace, input(2))).errors).toBeUndefined();
    const history = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      (tx) =>
        tx.query(
          `select e.data,e.entity_version=o.version as current from core.event e join planning.production_order o on o.id=e.entity_id where e.scope_id=$1 and e.event in ('planning.production_order.soft_lock_changed','planning.production_order.soft_lock_renewed') order by e.seq`,
          [plant],
        ),
    );
    expect(history.rows).toEqual([
      { data: { held: true }, current: true },
      { data: {}, current: true },
      { data: { held: false }, current: true },
    ]);
  });

  it('publishes the new order and its release, never private move targets', async () => {
    const { client, plant, first, second, viewer } = await plan();
    const events = async () =>
      (
        await db.command(
          { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
          (tx) =>
            tx.query(
              `select data from core.event where scope_id=$1 and event='planning.plan.revised'`,
              [plant],
            ),
        )
      ).rows;
    expect(await events()).toEqual([
      { data: { changedJobOrderIds: null } },
      { data: { changedJobOrderIds: null } },
    ]);
    await query(db.appUrl, 'select * from core.publish_events(500)');
    const changes = `query($after:ID){planningBoardChanges(after:$after){cursor changedJobOrderIds}}`;
    const before = await viewer.send<{ planningBoardChanges: { cursor: string } }>(changes);
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    expect(await events()).toHaveLength(2);
    await query(db.appUrl, 'select * from core.publish_events(500)');
    expect(
      await viewer.send(changes, { after: before.data?.planningBoardChanges.cursor }),
    ).toMatchObject({
      data: {
        planningBoardChanges: {
          changedJobOrderIds: expect.arrayContaining([first.jobOrderId, second.jobOrderId]),
        },
      },
    });
  });
  it('rejects duplicate moves even when the job UUID differs in case', async () => {
    const { client, first } = await plan();
    const duplicate = { ...first, jobOrderId: first.jobOrderId.toUpperCase() };
    expect(await client.send(replace, input(0, first, duplicate))).toMatchObject({
      errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
    });
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 0, changes: [] } },
    });
  });
  it('reports every job whose machine became unavailable', async () => {
    const { client, first, second, plant } = await plan();
    expect((await client.send(replace, input(0, first, second))).errors).toBeUndefined();
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      (tx) =>
        tx.query('update core.equipment set is_plannable=false where id=$1', [first.equipmentId]),
    );
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({
      errorCode: 'planning.schedule_conflict',
      details: {
        conflicts: expect.arrayContaining(
          [first, second].map(({ jobOrderId }) => ({
            jobOrderId,
            reason: 'planning.job_order.machine_unavailable',
          })),
        ),
      },
    });
  });
  it('rejects confirmation when the reviewed overlap disappeared', async () => {
    const { client, first, planner, release } = await plan();
    const other = await planner();
    const competing = (await release('PRESS-42')).first;
    expect((await other.send(replace, input(0, competing))).errors).toBeUndefined();
    expect((await other.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const refusal = (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions;
    expect(refusal).toMatchObject({
      errorCode: 'planning.confirm_conflicts',
      details: {
        conflicts: [
          { kind: 'OVERLAP', otherId: competing.jobOrderId, otherDisplayNumber: 'PRESS-42.1' },
        ],
      },
    });
    if (!refusal) throw new Error('Expected schedule conflicts');
    const { review } = refusal.details as { review: string };
    expect(
      (
        await other.send(
          replace,
          input(2, { ...competing, baseVersion: 2, setupStartAt: '2030-01-07T09:00:00.000Z' }),
        )
      ).errors,
    ).toBeUndefined();
    expect((await other.send(save, { input: { version: 3 } })).errors).toBeUndefined();
    const reply = await client.send(save, {
      input: { version: 1, review, reason: 'Original overlap' },
    });
    expect(reply.errors?.[0]?.extensions).toMatchObject({ errorCode: 'planning.review_changed' });
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 1, changes: [first] } },
    });
  });
  it('lets validators veto a run that crosses into maintenance', async () => {
    const { client, first } = await plan();
    expect(
      (await client.send(replace, input(0, { ...first, setupStartAt: '2030-01-07T11:55:00.000Z' })))
        .errors,
    ).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({
      errorCode: 'core.command_rejected',
      details: { rejectedBy: 'maintenance-window' },
    });
  });
  it('returns the saved revision and exact job interval', async () => {
    const { client, first, plant } = await plan();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const result = await client.send(
      `mutation{planningCommitScheduleChanges(input:{version:1}){revision placements{jobOrderId equipmentId setupStartAt runStartAt endAt}}}`,
    );
    expect(result.errors).toBeUndefined();
    const history = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      (tx) => tx.query('select revision from planning.schedule_commit where scope_id=$1', [plant]),
    );
    expect(result.data).toMatchObject({
      planningCommitScheduleChanges: {
        revision: history.rows[0]?.revision,
        placements: [
          {
            jobOrderId: first.jobOrderId,
            equipmentId: first.equipmentId,
            setupStartAt: first.setupStartAt,
            runStartAt: first.setupStartAt,
            endAt: '2030-01-07T07:10:00.000Z',
          },
        ],
      },
    });
  });
  it('E06-S10 saves the job in machine overtime during a plant holiday', async () => {
    const { client, first } = await plan();
    for (const change of [
      {
        kind: 'nonWorking',
        equipmentIds: [],
        startsLocal: '2030-01-07T00:00',
        endsLocal: '2030-01-08T00:00',
      },
      {
        kind: 'overtime',
        equipmentIds: [first.equipmentId],
        startsLocal: '2030-01-07T07:15',
        endsLocal: '2030-01-07T07:30',
      },
    ]) {
      const result = await client.send(
        `mutation($input:CoreCreateCalendarDeviationInput!){
        coreCreateCalendarDeviation(input:$input){id}
      }`,
        { input: { ...change, reason: 'Holiday cover' } },
      );
      expect(result.errors).toBeUndefined();
    }
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const result = await client.send(`mutation{planningCommitScheduleChanges(input:{version:1}){
      placements{setupStartAt endAt}
    }}`);
    expect(result.data).toEqual({
      planningCommitScheduleChanges: {
        placements: [
          { setupStartAt: '2030-01-07T07:15:00.000Z', endAt: '2030-01-07T07:25:00.000Z' },
        ],
      },
    });
  });
  it('validates the start after a new calendar shifts the draft into maintenance', async () => {
    const { client, first } = await plan();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const calendar = await client.send(
      `mutation($input:CoreCreateCalendarVersionInput!){coreCreateCalendarVersion(input:$input){id}}`,
      {
        input: {
          id: randomUUID(),
          effectiveFrom: '2030-01-07',
          weeksJson: JSON.stringify([
            [{ isoWeekday: 1, start: '12:00', end: '16:00', breaks: [] }],
          ]),
        },
      },
    );
    expect(calendar.errors).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({
      errorCode: 'core.command_rejected',
      details: { rejectedBy: 'maintenance-window' },
    });
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 1, changes: [first] } },
    });
  });
  it('keeps both moves private and the reservation intact when a validator vetoes Save', async () => {
    const { client, first, second, planner } = await plan();
    const blocked = { ...second, setupStartAt: '2030-01-07T12:00:00.000Z' };
    expect((await client.send(replace, input(0, first, blocked))).errors).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({
      errorCode: 'core.command_rejected',
      details: { rejectedBy: 'maintenance-window' },
    });
    expect(await client.send(read)).toMatchObject({
      data: {
        planningMyDraft: {
          version: 1,
          changes: expect.arrayContaining([
            expect.objectContaining(first),
            expect.objectContaining(blocked),
          ]),
        },
      },
    });
    const other = await planner();
    expect((await other.send(replace, input(0, first))).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.order_locked',
    });
    expect((await client.send(replace, input(1, first, second))).errors).toBeUndefined();
    expect((await client.send(save, { input: { version: 2 } })).errors).toBeUndefined();
  });
  it('refuses schedule save without scheduling permission', async () => {
    const { plant, slug, first, second } = await plan();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read', 'planning.jobOrder:lock'] },
    ]);
    const viewer = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const split = {
      jobOrderId: second.jobOrderId,
      baseVersion: 1,
      newJobOrderId: randomUUID(),
      quantity: '1',
    };
    expect((await viewer.send(edit, splitInput(0, [split], first))).errors).toBeUndefined();
    expect(
      (await viewer.send(save, { input: { version: 1, expectedSplitCount: 1 } })).errors?.[0]
        ?.extensions,
    ).toMatchObject({ code: 'FORBIDDEN', errorCode: 'core.forbidden' });
    expect(await toolHistory(plant)).toEqual([]);
    expect(await viewer.send(`{planningMyDraft{${splitFields}}}`)).toMatchObject({
      data: { planningMyDraft: { version: 1, splits: [{ newJobOrderId: split.newJobOrderId }] } },
    });
    expect(await viewer.send(read)).toMatchObject({
      data: { planningMyDraft: { version: 1, changes: [first] } },
    });
  });
  it('serializes overlapping saves from two hosts and asks the second planner to review', {
    timeout: 60000,
  }, async () => {
    const { client, first, release, plant } = await plan();
    const replica = await createTestApp({
      modules: ['core', 'planning'],
      hostFactory: hostFactoryWithPlugins([{ manifest: maintenanceWindow, migrationsDir: '' }]),
      database: db,
    });
    try {
      await replica.app.listen(0, '127.0.0.1');
      const other = gqlClient(await replica.app.getUrl(), {
        headers: await signInAt(replica.app, db.ownerUrl, plant),
      });
      for (let round = 0; round < 20; round++) {
        const a = round === 0 ? first : (await release()).first;
        const b = (await release()).first;
        const setupStartAt = new Date(
          Date.parse(first.setupStartAt) + round * 7 * 86400000,
        ).toISOString();
        const version = round * 2;
        expect(
          (await client.send(replace, input(version, { ...a, setupStartAt }))).errors,
        ).toBeUndefined();
        expect(
          (await other.send(replace, input(version, { ...b, setupStartAt }))).errors,
        ).toBeUndefined();
        const replies = await Promise.all(
          [client, other].map((c) => c.send(save, { input: { version: version + 1 } })),
        );
        expect(replies.filter((r) => !r.errors)).toHaveLength(1);
        expect(replies.find((r) => r.errors)?.errors?.[0]?.extensions).toMatchObject({
          errorCode: 'planning.confirm_conflicts',
          details: { conflicts: [{ kind: 'OVERLAP' }] },
        });
        const refused = replies[0]?.errors ? client : other;
        expect((await refused.send(replace, input(version + 1))).errors).toBeUndefined();
        const pairs = await db.command(
          { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
          (tx) =>
            tx.query(
              `select a.id from planning.job_order a join planning.job_order b
          on a.scope_id=b.scope_id and a.id<b.id and a.equipment_id=b.equipment_id
          and a.setup_start_at<b.end_at and b.setup_start_at<a.end_at where a.scope_id=$1`,
              [plant],
            ),
        );
        expect(pairs.rows).toEqual([]);
      }
    } finally {
      await replica.app.close();
    }
  });
  it('rolls back placements, events and draft cleanup if the final schedule record fails', async () => {
    const { client, first, second, plant } = await plan();
    expect((await client.send(replace, input(0, first, second))).errors).toBeUndefined();
    await withClient({ connectionString: db.ownerUrl }, async (tx) => {
      await tx.query('set role nm_mod_planning');
      await tx.query(
        'alter table planning.schedule_commit add constraint reject_test_save check (false) not valid',
      );
      try {
        expect((await client.send(save, { input: { version: 1 } })).errors).toHaveLength(1);
        expect(await client.send(read)).toMatchObject({
          data: { planningMyDraft: { version: 1, changes: [{ status: 'OK' }, { status: 'OK' }] } },
        });
        const jobs = await tx.query(
          'select equipment_id,version from planning.job_order where scope_id=$1',
          [plant],
        );
        expect(jobs.rows).toEqual([
          { equipment_id: null, version: 1 },
          { equipment_id: null, version: 1 },
        ]);
        const events = await db.command(
          { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
          (writer) =>
            writer.query(
              "select id from core.event where scope_id=$1 and event='planning.job_order.scheduled'",
              [plant],
            ),
        );
        expect(events.rows).toEqual([]);
      } finally {
        await tx.query('alter table planning.schedule_commit drop constraint reject_test_save');
      }
    });
    expect((await client.send(save, { input: { version: 1 } })).errors).toBeUndefined();
  });
  it('commits against the latest job version after an update leaves planning fields unchanged', async () => {
    const { client, first } = await plan();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    await withClient({ connectionString: db.ownerUrl }, async (tx) => {
      await tx.query('set role nm_mod_planning');
      await tx.query('update planning.job_order set quantity=quantity where id=$1', [
        first.jobOrderId,
      ]);
      expect(await client.send(save, { input: { version: 1 } })).toMatchObject({
        data: { planningCommitScheduleChanges: { version: 2, changes: [] } },
      });
      const saved = await tx.query(
        'select version,equipment_id from planning.job_order where id=$1',
        [first.jobOrderId],
      );
      expect(saved.rows).toEqual([{ version: 3, equipment_id: first.equipmentId }]);
    });
  });

  it('#79 identifies the current holder and then the planning writer for moves and splits', async () => {
    const { client, plant, first, second, planner, orderId, viewer } = await plan();
    const other = await planner();
    const split = {
      jobOrderId: second.jobOrderId,
      newJobOrderId: randomUUID(),
      baseVersion: 1,
      quantity: '1',
    };
    expect((await client.send(edit, splitInput(0, [split], first))).errors).toBeUndefined();
    expect((await viewer.send(conflicts)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.forbidden',
    });
    const check = async (row: Record<string, unknown>) => {
      expect(await client.send(conflicts)).toMatchObject({
        data: { planningMyDraft: { changes: [row], splits: [row] } },
      });
    };
    await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plant],
        reason: 'Expire reservation',
      },
      (tx) =>
        tx.query(
          `update planning.soft_lock set taken_at=now()-interval '2 hours',expires_at=now()-interval '1 hour'`,
        ),
    );
    await check({ status: 'LOCK_LOST', holderName: null, changedByName: null });
    expect((await other.send(replace, input(0, first, second))).errors).toBeUndefined();
    const { holderId, takenAt } = await reservation(client, orderId);
    await withClient({ connectionString: db.authUrl }, async (auth) => {
      await auth.query('update auth.user set name=$2 where id=$1', [holderId, 'Planner B']);
      await check({ status: 'LOCK_LOST', holderName: 'Planner B', takenAt, changedByName: null });
      expect((await other.send(save, { input: { version: 1 } })).errors).toBeUndefined();
      await db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'Touch jobs' },
        (tx) => tx.query('update planning.job_order set quantity=quantity'),
      );
      await check({
        status: 'STALE',
        holderName: null,
        changedByName: 'Planner B',
        operationLocked: false,
      });
      await auth.query('update auth.user set banned=true where id=$1', [holderId]);
      await check({ status: 'STALE', changedByName: null });
      await auth.query('update auth.user set banned=false where id=$1', [holderId]);
      await db.command(
        {
          principal: { type: 'system', id: 'fixture' },
          scopes: [plant],
          reason: 'Correct quantities without a user',
        },
        (tx) => tx.query('update planning.job_order set quantity=quantity+1'),
      );
      await check({ status: 'STALE', changedByName: null });
    });
  });
  it('retakes an expired reservation only while the base version is current', async () => {
    const { client, plant, first, planner } = await plan();
    const other = await planner();
    const expire = () =>
      db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
        (tx) =>
          tx.query(
            `update planning.soft_lock set taken_at=now()-interval '2 hours',expires_at=now()-interval '1 hour'`,
          ),
      );
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    await expire();
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { changes: [{ status: 'LOCK_LOST' }] } },
    });
    expect((await other.send(replace, input(0, first))).errors).toBeUndefined();
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.schedule_conflict' });
    await expire();
    expect((await other.send(save, { input: { version: 1 } })).errors).toBeUndefined();
    expect(await client.send(read)).toMatchObject({
      data: { planningMyDraft: { changes: [{ status: 'STALE' }] } },
    });
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.schedule_conflict' });
  });
  it('commits nothing when the second job starts, then saves after discarding that move', async () => {
    const { client, first, second, plant } = await plan();
    expect((await client.send(replace, input(0, first, second))).errors).toBeUndefined();
    await withClient({ connectionString: db.ownerUrl }, async (tx) => {
      await tx.query('set role nm_mod_planning');
      await tx.query(`update planning.job_order set status='active' where id=$1`, [
        second.jobOrderId,
      ]);
    });
    expect(await client.send(read)).toMatchObject({
      data: {
        planningMyDraft: {
          changes: expect.arrayContaining([expect.objectContaining({ status: 'STARTED' })]),
        },
      },
    });
    expect(
      (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions,
    ).toMatchObject({
      errorCode: 'planning.schedule_conflict',
      details: { conflicts: [{ jobOrderId: second.jobOrderId, reason: 'STARTED' }] },
    });
    const board = `{planningBoard(from:"2030-01-07T06:00:00Z",to:"2030-01-07T16:00:00Z"){id equipmentId endAt}}`;
    expect(await client.send(board)).toMatchObject({ data: { planningBoard: [] } });
    // A started job must not prevent changes to the remaining draft or lose its warning.
    expect(
      await client.send(
        replace,
        input(1, { ...first, setupStartAt: '2030-01-07T06:30:00.000Z' }, second),
      ),
    ).toMatchObject({
      data: {
        planningReplaceDraft: {
          version: 2,
          changes: expect.arrayContaining([expect.objectContaining({ status: 'STARTED' })]),
        },
      },
    });
    expect((await client.send(replace, input(2, first))).errors).toBeUndefined();
    expect(await client.send(save, { input: { version: 3 } })).toMatchObject({
      data: { planningCommitScheduleChanges: { version: 4, changes: [] } },
    });
    expect(await client.send(board)).toMatchObject({
      data: {
        planningBoard: [
          {
            id: first.jobOrderId,
            equipmentId: first.equipmentId,
            endAt: '2030-01-07T07:10:00.000Z',
          },
        ],
      },
    });
    const events = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      (tx) =>
        tx.query(
          `select data from core.event where scope_id=$1 and event='planning.plan.revised' and data->'changedJobOrderIds' @> $2::jsonb`,
          [plant, JSON.stringify([first.jobOrderId])],
        ),
    );
    expect(events.rows).toHaveLength(1);
  });
  it('requires a reason to commit overlapping jobs and leaves both moves in the draft on refusal', async () => {
    const { client, first, second, plant } = await plan();
    expect(
      (await client.send(replace, input(0, first, { ...second, setupStartAt: first.setupStartAt })))
        .errors,
    ).toBeUndefined();
    const refusal = (await client.send(save, { input: { version: 1 } })).errors?.[0]?.extensions;
    expect(refusal).toMatchObject({
      errorCode: 'planning.confirm_conflicts',
      details: { review: expect.any(String) },
    });
    if (!refusal) throw new Error('Expected schedule conflicts');
    const review = (refusal.details as { review: string }).review;
    expect(
      (
        await client.send(save, {
          input: { version: 1, reason: 'Approved parallel trial', review: '0'.repeat(64) },
        })
      ).errors?.[0]?.extensions,
    ).toMatchObject({ errorCode: 'planning.confirm_conflicts' });
    expect((await client.send(read)).data).toMatchObject({
      planningMyDraft: { version: 1, changes: [{}, {}] },
    });
    expect(
      await client.send(save, { input: { version: 1, reason: 'Approved parallel trial', review } }),
    ).toMatchObject({ data: { planningCommitScheduleChanges: { version: 2, changes: [] } } });
    const { rows } = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' },
      (tx) => tx.query(`select reason,conflicts from planning.schedule_commit`),
    );
    expect(rows).toMatchObject([
      {
        reason: 'Approved parallel trial',
        conflicts: expect.arrayContaining([expect.objectContaining({ kind: 'OVERLAP' })]),
      },
    ]);
  });
});
