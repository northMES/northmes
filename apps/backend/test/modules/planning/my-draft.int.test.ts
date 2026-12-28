// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  givenCompany,
  hostFactory,
  queryAsCore,
  signIn,
  signInAt,
} from '@northmes/backend/testing';
import { createTestApp, gqlClient, query, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const fields =
  'version changes { jobOrderId displayNumber equipmentId baseVersion status setupStartAt runStartAt endAt plannedRunS plannedSetupS }';
const read = `{planningMyDraft{${fields}}}`;
const replace = `mutation($input:PlanningReplaceDraftInput!){planningReplaceDraft(input:$input){${fields}}}`;
const input = (version: number, ...moves: unknown[]) => ({
  input: { version, moves: JSON.stringify(moves) },
});

describe('E07-S03 planner drafts', () => {
  const db = useTestDatabase();
  let app: TestApp;
  beforeAll(async () => {
    app = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });
  async function setup() {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const url = await app.app.getUrl();
    const planner = async () =>
      gqlClient(url, { headers: await signInAt(app.app, db.ownerUrl, plant) });
    const client = await planner();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const viewer = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
    return { plant, slug, company, planner, client, viewer };
  }
  async function plan() {
    const place = await setup();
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
    insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
    select $1,route.id,step,'Cut',60,'SECOND' from route cross join generate_series(1,2) step returning id`,
      [company, article, plant],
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
    async function release() {
      const orderId = randomUUID();
      expect(
        (
          await client.send(
            `mutation($input:PlanningCreateProductionOrderInput!){planningCreateProductionOrder(input:$input){id}}`,
            {
              input: {
                id: orderId,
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
      const jobs = await client.send<{ planningJobOrders: { edges: { node: { id: string } }[] } }>(
        `query($id:ID!){planningJobOrders(productionOrderId:$id,first:10){edges{node{id}}}}`,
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
      return { first, second, orderId };
    }
    return { ...place, ...(await release()), release };
  }
  it('keeps a transferred move blocked while autosaving another order', async () => {
    const { client, planner, first, orderId, release } = await plan();
    const next = await release();
    const other = await planner();
    expect((await client.send(replace, input(0, first))).errors).toBeUndefined();
    const state = await client.send<{ planningMyDraft: { changes: { holderId: string }[] } }>(
      '{planningMyDraft{changes{holderId}}}',
    );
    const transfer = await other.send(
      `mutation($input:PlanningBreakSoftLockInput!){planningBreakSoftLock(input:$input){version}}`,
      {
        input: {
          version: 0,
          productionOrderId: orderId,
          expectedHolderId: state.data?.planningMyDraft.changes[0]?.holderId,
          reason: 'Urgent repair',
        },
      },
    );
    expect(transfer.errors).toBeUndefined();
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
    expect((await other.send(replace, input(1, first))).errors).toBeUndefined();
  });
  it('permits one concurrent reservation and checks holder and reason before transfer', async () => {
    const { client, planner, viewer, first, orderId, plant } = await plan();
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
      reason: 'Urgent repair',
      version: 0,
    };
    expect(
      (await viewer.send(mutation, { input: transfer })).errors?.[0]?.extensions,
    ).toMatchObject({ code: 'FORBIDDEN' });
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
      errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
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
});
