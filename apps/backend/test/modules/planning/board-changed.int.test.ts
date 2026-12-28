// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { givenCompany, hostFactory, queryAsCore, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, query, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const changes = `query($after: ID) { planningBoardChanges(after: $after) { cursor changedJobOrderIds } }`;

describe('E07-S09 board changes', () => {
  const db = useTestDatabase();
  let host: TestApp;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await host?.app.close();
  });

  async function subscriber(permission: string) {
    const {
      plants: [plantId = '', other = ''],
      slugs: [slug = ''],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      { scopeId: plantId, permissions: [permission] },
    ]);
    const client = gqlClient(await host.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    return { client, plantId, other };
  }

  it('refuses a member without order read', async () => {
    const { client } = await subscriber('core.article:read');
    const refusal = { errors: [{ extensions: { code: 'FORBIDDEN' } }] };
    expect(await client.send(changes)).toMatchObject(refusal);
  });

  it('delivers only newly published job ids at the selected plant and stops on revocation', async () => {
    const { client, plantId, other } = await subscriber('planning.productionOrder:read');
    async function revise(scope: string, job: string) {
      const id = randomUUID();
      await db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [scope], reason: 'fixture' },
        (tx) =>
          tx.query(
            `insert into core.event (id,event,entity_type,entity_id,entity_version,scope_id,data,context)
          values ($1,'planning.plan.revised','planning.plan',$2,1,$2,$3,'{}')`,
            [id, scope, JSON.stringify({ changedJobOrderIds: [job] })],
          ),
      );
      return id;
    }
    await revise(plantId, randomUUID());
    await query(db.appUrl, 'select * from core.publish_events(500)');
    const baseline = await client.send<{ planningBoardChanges: { cursor: string } }>(changes);
    const after = baseline.data?.planningBoardChanges.cursor;
    expect(after).toBeTruthy();
    const job = randomUUID();
    const foreign = await revise(other, randomUUID());
    await revise(plantId, job);
    await revise(plantId, job);
    await query(db.appUrl, 'select * from core.publish_events(500)');
    await revise(plantId, randomUUID());
    expect(await client.send(changes, { after: foreign })).toMatchObject({
      errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
    });
    expect(await client.send(changes, { after })).toMatchObject({
      data: { planningBoardChanges: { changedJobOrderIds: [job] } },
    });
    await queryAsCore(db.ownerUrl, 'delete from core.role_assignment where scope_id = $1', [
      plantId,
    ]);
    await query(db.appUrl, 'select * from core.publish_events(500)');
    expect(await client.send(changes, { after })).toMatchObject({
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
  });
});
