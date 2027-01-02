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
    return { client, plantId, other, slug };
  }

  it('refuses a member without order read', async () => {
    const { client } = await subscriber('core.article:read');
    const refusal = { errors: [{ extensions: { code: 'FORBIDDEN' } }] };
    expect(await client.send(changes)).toMatchObject(refusal);
  });

  it('E07-S09 refreshes company tools across plants but keeps plant tools local', async () => {
    const { company, plants, slugs } = await givenCompany(db.ownerUrl, { plants: 2 });
    const url = await host.app.getUrl();
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      {
        scopeId: company,
        permissions: ['core.tool:create', 'core.tool:read', 'core.tool:archive'],
      },
    ]);
    const writer = gqlClient(url, {
      headers: { authorization, 'x-northmes-plant': slugs[0] ?? '' },
    });
    async function read(index: number, tools: boolean) {
      const { authorization } = await signIn(host.app, db.ownerUrl, [
        {
          scopeId: plants[index] ?? '',
          permissions: [
            'planning.productionOrder:read',
            'core.article:read',
            'core.routing:read',
            ...(tools ? ['core.tool:read'] : []),
          ],
        },
      ]);
      return gqlClient(url, { headers: { authorization, 'x-northmes-plant': slugs[index] ?? '' } });
    }
    const first = await read(0, true);
    const second = await read(1, true);
    const limited = await read(0, false);
    const create = `mutation($input:CoreCreateToolInput!){coreCreateTool(input:$input){id}}`;
    const id = randomUUID();
    expect(
      await writer.send(create, { input: { id, code: 'A', name: 'Die', scope: 'company' } }),
    ).toMatchObject({ data: { coreCreateTool: { id } } });
    await query(db.appUrl, 'select * from core.publish_events(500)');
    const page = await second.send<{ planningBoardChanges: { cursor: string } }>(changes, {
      after: 'start',
    });
    expect(page).toMatchObject({ data: { planningBoardChanges: { changedJobOrderIds: null } } });
    const after = page.data?.planningBoardChanges.cursor;
    if (!after || after === 'start') throw new Error('Missing company tool cursor');
    expect(
      await writer.send(create, {
        input: { id: randomUUID(), code: 'B', name: 'Die', scope: 'plant' },
      }),
    ).toMatchObject({ data: { coreCreateTool: { id: expect.any(String) } } });
    await query(db.appUrl, 'select * from core.publish_events(500)');
    expect(await second.send(changes, { after })).toMatchObject({
      data: { planningBoardChanges: { cursor: after, changedJobOrderIds: [] } },
    });
    expect(await first.send(changes, { after })).toMatchObject({
      data: { planningBoardChanges: { changedJobOrderIds: null } },
    });
    expect(await limited.send(changes, { after: 'start' })).toMatchObject({
      data: { planningBoardChanges: { cursor: 'start', changedJobOrderIds: [] } },
    });
    expect(
      await writer.send(
        `mutation($input:CoreArchiveToolInput!){coreArchiveTool(input:$input){id}}`,
        { input: { id, expectedVersion: 1 } },
      ),
    ).toMatchObject({ data: { coreArchiveTool: { id } } });
    await query(db.appUrl, 'select * from core.publish_events(500)');
    const archived = await second.send<{ planningBoardChanges: { cursor: string } }>(changes, {
      after,
    });
    expect(archived).toMatchObject({
      data: { planningBoardChanges: { changedJobOrderIds: null } },
    });
    const archiveCursor = archived.data?.planningBoardChanges.cursor;
    if (!archiveCursor || archiveCursor === after) throw new Error('Missing archive cursor');
    expect(
      await writer.send(
        `mutation($input:CoreRestoreToolInput!){coreRestoreTool(input:$input){id}}`,
        { input: { id, expectedVersion: 2 } },
      ),
    ).toMatchObject({ data: { coreRestoreTool: { id } } });
    await query(db.appUrl, 'select * from core.publish_events(500)');
    expect(await second.send(changes, { after: archiveCursor })).toMatchObject({
      data: { planningBoardChanges: { changedJobOrderIds: null } },
    });
    // A client that lost tool access can resume at the company cursor. Neither
    // the plant create nor the later company archive may advance its position.
    expect(await limited.send(changes, { after })).toMatchObject({
      data: { planningBoardChanges: { cursor: after, changedJobOrderIds: [] } },
    });
  });

  it('E07-S09 refreshes tool assignments only for readers of the plant’s tool choices', async () => {
    const { plantId, other, slug } = await subscriber('planning.productionOrder:read');
    const event = randomUUID();
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plantId, other], reason: 'assign' },
      (tx) =>
        tx.query(
          `insert into core.event (id,event,entity_type,entity_id,entity_version,scope_id,data,context)
         values ($1,'core.operation_tool.changed','core.operation_tool',gen_random_uuid(),1,$2,'{}','{}'),
         (gen_random_uuid(),'core.operation_tool.changed','core.operation_tool',gen_random_uuid(),1,$3,'{}','{}')`,
          [event, plantId, other],
        ),
    );
    await query(db.appUrl, 'select * from core.publish_events(500)');
    const reads = ['core.routing:read', 'core.article:read', 'core.tool:read'];
    for (const missing of [...reads, undefined]) {
      const permissions = ['planning.productionOrder:read', ...reads.filter((p) => p !== missing)];
      const { authorization } = await signIn(host.app, db.ownerUrl, [
        { scopeId: plantId, permissions },
      ]);
      const reader = gqlClient(await host.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': slug },
      });
      const cursor = missing ? 'start' : event;
      expect(await reader.send(changes)).toMatchObject({
        data: { planningBoardChanges: { cursor } },
      });
      expect(await reader.send(changes, { after: 'start' })).toMatchObject({
        data: { planningBoardChanges: { cursor, changedJobOrderIds: missing ? [] : null } },
      });
    }
  });

  it('#1265 rejects impossible dates before conversion and requires an explicit zone', async () => {
    const { client } = await subscriber('planning.productionOrder:read');
    for (const from of [
      '2030-02-30T00:00:00Z',
      '2030-02-29T12:00:00+01:00',
      '2030-02-28T12:00:00',
      '2030-02-28',
      '2030-02-28T24:00:00Z',
      '2030-02-28T12:00:00+24:00',
      '2030-02-28T12:00:00.0001Z',
    ]) {
      expect(
        await client.send(
          `{planningBoardChanges(from:"${from}",to:"2030-03-05T00:00:00Z"){cursor}}`,
        ),
        from,
      ).toMatchObject({
        errors: [
          { extensions: { code: 'BAD_USER_INPUT', errorCode: 'planning.board.invalid_range' } },
        ],
      });
    }
  });

  it('#97 refuses incomplete, empty and reversed board ranges', async () => {
    const { client } = await subscriber('planning.productionOrder:read');
    const from = '2030-01-02T00:00:00Z';
    for (const to of [
      null,
      from,
      '2030-01-01T00:00:00Z',
      '2030-01-02T01:00:00+02:00',
      '2030-02-30T00:00:00Z',
    ]) {
      expect(
        await client.send(
          `query($from:String,$to:String){planningBoardChanges(from:$from,to:$to){cursor}}`,
          { from, to },
        ),
      ).toMatchObject({ errors: [{ extensions: { code: 'BAD_USER_INPUT' } }] });
    }
  });

  it('#72 reloads the board after a calendar change only for calendar readers', async () => {
    const { client, plantId, slug } = await subscriber('planning.productionOrder:read');
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plantId], reason: 'holiday' },
      (tx) =>
        tx.query(
          `insert into core.event (id,event,entity_type,entity_id,entity_version,scope_id,data,context)
        values (gen_random_uuid(),'core.calendar.availability_changed','core.calendar',$1,1,$1,$2,'{}')`,
          [
            plantId,
            JSON.stringify({
              plantId,
              all: true,
              fromLocal: null,
              toLocal: null,
            }),
          ],
        ),
    );
    await query(db.appUrl, 'select * from core.publish_events(500)');
    expect(await client.send(changes)).toMatchObject({
      data: { planningBoardChanges: { cursor: 'start', changedJobOrderIds: [] } },
    });
    expect(await client.send(changes, { after: 'start' })).toMatchObject({
      data: { planningBoardChanges: { cursor: 'start', changedJobOrderIds: [] } },
    });
    const { authorization } = await signIn(host.app, db.ownerUrl, [
      { scopeId: plantId, permissions: ['planning.productionOrder:read', 'core.calendar:read'] },
    ]);
    const reader = gqlClient(await host.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const page = await reader.send<{ planningBoardChanges: { cursor: string } }>(changes, {
      after: 'start',
    });
    expect(page).toMatchObject({
      data: {
        planningBoardChanges: {
          cursor: expect.not.stringMatching(/^start$/),
          changedJobOrderIds: null,
        },
      },
    });
    const after = page.data?.planningBoardChanges.cursor;
    const job = randomUUID();
    const revision = randomUUID();
    await db.command(
      {
        principal: { type: 'system', id: 'fixture' },
        scopes: [plantId],
        reason: 'holiday and job',
      },
      (tx) =>
        tx.query(
          `insert into core.event (id,event,entity_type,entity_id,entity_version,scope_id,data,context)
           values (gen_random_uuid(),'core.calendar.availability_changed','core.calendar',$1,2,$1,$2,'{}'),
                  ($3,'planning.plan.revised','planning.plan',$1,1,$1,$4,'{}')`,
          [
            plantId,
            JSON.stringify({ plantId, all: true, fromLocal: null, toLocal: null }),
            revision,
            JSON.stringify({ changedJobOrderIds: [job] }),
          ],
        ),
    );
    await query(db.appUrl, 'select * from core.publish_events(500)');
    // Resume the reader's cursor with only order read. Skip the second holiday.
    expect(await client.send(changes, { after })).toMatchObject({
      data: { planningBoardChanges: { cursor: revision, changedJobOrderIds: [job] } },
    });
  });

  it('resumes after 100 revisions and requests a full reload above 200 IDs or for a changed order', async () => {
    const { client, plantId } = await subscriber('planning.productionOrder:read');
    const jobs = Array.from({ length: 200 }, () => randomUUID());
    const tail = randomUUID();
    const events = [
      ...Array.from({ length: 100 }, (_, i) => jobs.slice(2 * i, 2 * i + 2)),
      jobs,
      [randomUUID()],
    ];
    async function publish(pages: (string[] | null)[]) {
      await db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [plantId], reason: 'fixture' },
        (tx) =>
          tx.query(
            `insert into core.event (id,event,entity_type,entity_id,entity_version,scope_id,data,context)
             select gen_random_uuid(),'planning.plan.revised','planning.plan',$1,n,$1,
               jsonb_build_object('changedJobOrderIds',ids),'{}'
             from jsonb_array_elements($2::jsonb) with ordinality as changes(ids,n) order by n`,
            [plantId, JSON.stringify(pages)],
          ),
      );
      await query(db.appUrl, 'select * from core.publish_events(500)');
    }
    let after = 'start';
    async function read(expected: string[] | null) {
      const result = await client.send<{ planningBoardChanges: { cursor: string } }>(changes, {
        after,
      });
      expect(result).toMatchObject({
        data: { planningBoardChanges: { changedJobOrderIds: expected } },
      });
      const cursor = result.data?.planningBoardChanges.cursor;
      if (!cursor || cursor === after) throw new Error('Board cursor did not advance');
      after = cursor;
    }
    await publish(events);
    await read(jobs);
    await read(null);
    await publish([null]);
    await read(null);
    await publish([[tail]]);
    await read([tail]);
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
    await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plantId], reason: 'fixture' },
      async (tx) => {
        // Keep the committed tail unpublished while the two HTTP requests run.
        await tx.query("select pg_advisory_xact_lock(hashtextextended('core.publish_events', 0))");
        const unpublished = await revise(plantId, randomUUID());
        for (const cursor of [foreign, unpublished]) {
          expect(await client.send(changes, { after: cursor })).toMatchObject({
            errors: [
              {
                extensions: { code: 'BAD_USER_INPUT', errorCode: 'planning.board.unknown_cursor' },
              },
            ],
          });
        }
        expect(await client.send(changes, { after })).toMatchObject({
          data: { planningBoardChanges: { changedJobOrderIds: [job] } },
        });
      },
    );
    await queryAsCore(db.ownerUrl, 'delete from core.role_assignment where scope_id = $1', [
      plantId,
    ]);
    await query(db.appUrl, 'select * from core.publish_events(500)');
    expect(await client.send(changes, { after })).toMatchObject({
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
  });
});
