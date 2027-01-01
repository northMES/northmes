// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  givenCompany,
  hostFactory,
  signIn,
  signInAt,
} from '@northmes/backend/testing';
import {
  type CommandTransaction,
  createTestApp,
  gqlClient,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const record = `mutation($input:PlanningRecordStockCountInput!){
  planningRecordStockCount(input:$input){id version quantity stockUnit countedAt reason source}
}`;
const fields = `articleId articleCode articleName warehouseId stockUnit version quantity countedAt source`;
const detail = `query($warehouseId:ID!,$articleId:ID!){
  planningManualStockItem(warehouseId:$warehouseId,articleId:$articleId){${fields}}
}`;
const list = `query($warehouseId:ID!,$after:String,$search:String){
  planningManualStock(warehouseId:$warehouseId,first:1,after:$after,search:$search){
    totalCount pageInfo{endCursor hasNextPage} edges{node{${fields}}}
  }
}`;
const history = `query($warehouseId:ID!,$articleId:ID!,$after:String){
  planningStockCountHistory(warehouseId:$warehouseId,articleId:$articleId,first:1,after:$after){
    totalCount pageInfo{endCursor hasNextPage} edges{node{id version quantity stockUnit countedAt reason source}}
  }
}`;
const reads = ['core.article:read', 'core.warehouse:read', 'planning.stock:read'];

describe('manual stock counts', () => {
  const db = useTestDatabase();
  let app: TestApp;
  beforeAll(async () => {
    app = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });
  async function place() {
    const {
      company,
      plants: [plant, other],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!plant || !other || !slug) throw new Error('Missing plant');
    const articleId = await givenArticle(db.ownerUrl, {
      code: 'A',
      name: 'Axle',
      plants: [plant, other],
    });
    const warehouseId = randomUUID();
    const sibling = randomUUID();
    const fixture = {
      principal: { type: 'system' as const, id: 'fixture' },
      scopes: [company, plant, other],
      reason: 'Warehouse mapping',
    };
    await db.command(fixture, (tx) =>
      tx.query(
        `insert into core.warehouse(id,company_id,scope_id,scope_span,plant_id,code,name)
       select w.id,s.id,s.id,s.span,w.plant,w.code,'Stores' from core.scope s cross join
       (values ($2::uuid,$3::uuid,'A'),($4::uuid,$5::uuid,'B')) w(id,plant,code) where s.id=$1`,
        [company, warehouseId, plant, sibling, other],
      ),
    );
    const url = await app.app.getUrl();
    const client = gqlClient(url, { headers: await signInAt(app.app, db.ownerUrl, plant) });
    const restricted = async (permissions: string[]) => {
      const { authorization } = await signIn(app.app, db.ownerUrl, [
        { scopeId: plant, permissions },
      ]);
      return gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
    };
    const input = {
      articleId,
      warehouseId,
      quantity: '0',
      stockUnit: 'PIECE',
      expectedVersion: 0,
      reason: '  Cycle count  ',
    };
    return { client, restricted, input, plant, other, company, sibling, fixture };
  }

  it('E06-S07 refuses a count without plant count rights before disclosing the current version', async () => {
    const { restricted, input } = await place();
    const reader = await restricted(reads);
    expect(
      (await reader.send(record, { input: { ...input, expectedVersion: 8 } })).errors?.[0]
        ?.extensions?.errorCode,
    ).toBe('core.forbidden');
  });

  async function waitForWriters(
    tx: CommandTransaction,
    requests: Promise<unknown>[],
    lock: string,
  ) {
    let finished = false;
    const done = () => {
      finished = true;
    };
    void Promise.race(requests).then(done, done);
    const deadline = Date.now() + 10000;
    while (!finished && Date.now() < deadline) {
      const { rows } = await tx.query(
        `select distinct pid from pg_locks
        where not granted and locktype=$1 and pg_backend_pid()=any(pg_blocking_pids(pid))`,
        [lock],
      );
      if (rows.length === requests.length) return;
    }
    throw new Error(`Expected ${requests.length} writers waiting on ${lock}`);
  }

  it('E06-S07 identifies each invalid stock key without echoing the submitted values', async () => {
    const { client } = await place();
    const result = await client.send(detail, {
      warehouseId: 'invalid-marker',
      articleId: 'invalid-marker',
    });
    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'BAD_USER_INPUT',
      errorCode: 'planning.stock.invalid_lookup',
      fieldErrors: [
        { path: ['warehouseId'], code: 'invalid_format' },
        { path: ['articleId'], code: 'invalid_format' },
      ],
    });
    expect(JSON.stringify(result.errors)).not.toContain('invalid-marker');
  });

  it('E06-S07 rechecks the stock unit after waiting for a competing unit change', async () => {
    const { client, input, fixture } = await place();
    const { pending } = await db.command(fixture, async (tx) => {
      await tx.query("update core.article set stock_unit='METRE' where id=$1", [input.articleId]);
      const pending = client.send(record, { input });
      await waitForWriters(tx, [pending], 'advisory');
      return { pending };
    });
    expect((await pending).errors?.[0]?.extensions?.errorCode).toBe('core.version_conflict');
    expect(await client.send(detail, input)).toMatchObject({
      data: { planningManualStockItem: { stockUnit: 'METRE', quantity: null, version: 0 } },
    });
    expect(await client.send(history, input)).toMatchObject({
      data: { planningStockCountHistory: { totalCount: 0 } },
    });
  });

  it('E06-S07 serializes two first counts and preserves zero and an exact recount in history', async () => {
    const { restricted, input, fixture, plant } = await place();
    const client = await restricted([...reads, 'planning.stock:count']);
    expect(await client.send(detail, input)).toMatchObject({
      data: {
        planningManualStockItem: {
          version: 0,
          quantity: null,
          source: null,
          countedAt: null,
          stockUnit: 'PIECE',
          articleCode: 'A',
          articleName: 'Axle',
        },
      },
    });
    // Both commands must have read version zero and reached the unique index before either wins.
    const requests = await db.command(fixture, async (tx) => {
      await tx.query('savepoint hold_version');
      await tx.query(
        `insert into planning.stock_count(scope_id,warehouse_id,article_id,version,quantity,stock_unit,reason,counted_by)
        values($1,$2,$3,1,7,'PIECE','Temporary observation',uuidv7())`,
        [plant, input.warehouseId, input.articleId],
      );
      const pending = [client.send(record, { input }), client.send(record, { input })];
      await waitForWriters(tx, pending, 'transactionid');
      await tx.query('rollback to savepoint hold_version');
      return pending;
    });
    const results = await Promise.all(requests);
    expect(results.filter((result) => !result.errors)).toHaveLength(1);
    expect(results.find((result) => result.errors)?.errors?.[0]?.extensions?.errorCode).toBe(
      'core.version_conflict',
    );
    expect(await client.send(detail, input)).toMatchObject({
      data: {
        planningManualStockItem: {
          version: 1,
          quantity: '0.000000',
          source: 'manual',
          countedAt: expect.any(String),
        },
      },
    });
    const next = {
      ...input,
      expectedVersion: 1,
      quantity: '999999999999.999999',
      reason: 'Recount',
    };
    expect(await client.send(record, { input: next })).toMatchObject({
      data: {
        planningRecordStockCount: {
          version: 2,
          quantity: '999999999999.999999',
          stockUnit: 'PIECE',
          reason: 'Recount',
          source: 'manual',
        },
      },
    });
    expect((await client.send(record, { input: next })).errors?.[0]?.extensions?.errorCode).toBe(
      'core.version_conflict',
    );
    const first = await client.send(history, input);
    expect(first).toMatchObject({
      data: {
        planningStockCountHistory: {
          totalCount: 2,
          edges: [{ node: { version: 2, quantity: '999999999999.999999' } }],
        },
      },
    });
    if (!first.data) throw new Error('Missing count history');
    const { pageInfo } = first.data.planningStockCountHistory as {
      pageInfo: { endCursor: string };
    };
    expect(await client.send(history, { ...input, after: pageInfo.endCursor })).toMatchObject({
      data: {
        planningStockCountHistory: {
          edges: [{ node: { version: 1, quantity: '0.000000', reason: 'Cycle count' } }],
        },
      },
    });
  });

  it('E06-S07 pages only active assigned articles and hides a remapped warehouse including history', async () => {
    const { client, input, plant, other, company, fixture, sibling } = await place();
    const second = await givenArticle(db.ownerUrl, {
      code: 'B',
      name: 'Bearing',
      allPlants: true,
      company,
    });
    const archived = await givenArticle(db.ownerUrl, {
      code: 'C',
      name: 'Retired',
      plants: [plant],
      archivedAt: new Date(),
    });
    const unassigned = await givenArticle(db.ownerUrl, {
      code: 'D',
      name: 'Other',
      plants: [other],
    });
    const foreign = await givenCompany(db.ownerUrl, { plants: 1 });
    const outside = await givenArticle(db.ownerUrl, {
      code: 'E',
      name: 'External',
      company: foreign.company,
      allPlants: true,
    });
    for (const articleId of [archived, unassigned, outside]) {
      expect(
        (await client.send(record, { input: { ...input, articleId } })).errors?.[0]?.extensions
          ?.code,
      ).toBe('NOT_FOUND');
      expect(await client.send(detail, { ...input, articleId })).toMatchObject({
        data: { planningManualStockItem: null },
      });
    }
    expect(
      (await client.send(record, { input: { ...input, warehouseId: sibling } })).errors?.[0]
        ?.extensions?.code,
    ).toBe('NOT_FOUND');
    expect((await client.send(record, { input })).errors).toBeUndefined();
    const first = await client.send(list, input);
    expect(first).toMatchObject({
      data: {
        planningManualStock: {
          totalCount: 2,
          pageInfo: { hasNextPage: true },
          edges: [{ node: { articleId: input.articleId, quantity: '0.000000' } }],
        },
      },
    });
    if (!first.data) throw new Error('Missing stock page');
    const { pageInfo } = first.data.planningManualStock as { pageInfo: { endCursor: string } };
    for (const args of [{ after: pageInfo.endCursor }, { search: 'ear' }]) {
      expect(await client.send(list, { ...input, ...args })).toMatchObject({
        data: {
          planningManualStock: {
            edges: [{ node: { articleId: second, quantity: null, version: 0 } }],
          },
        },
      });
    }
    await db.command(fixture, (tx) =>
      tx.query('update core.warehouse set plant_id=$1 where id=$2', [other, input.warehouseId]),
    );
    expect(await client.send(list, input)).toMatchObject({
      data: { planningManualStock: { totalCount: 0, edges: [] } },
    });
    expect(await client.send(detail, input)).toMatchObject({
      data: { planningManualStockItem: null },
    });
    expect(await client.send(history, input)).toMatchObject({
      data: { planningStockCountHistory: { totalCount: 0, edges: [] } },
    });
    const moved = gqlClient(await app.app.getUrl(), {
      headers: await signInAt(app.app, db.ownerUrl, other),
    });
    expect(await moved.send(detail, input)).toMatchObject({
      data: { planningManualStockItem: { version: 0, quantity: null } },
    });
    expect(await moved.send(history, input)).toMatchObject({
      data: { planningStockCountHistory: { totalCount: 0 } },
    });
  });

  it('E06-S07 isolates observations in Postgres and denies history edits by the runtime role', async () => {
    const { client, input, fixture, other } = await place();
    expect((await client.send(record, { input })).errors).toBeUndefined();
    const select = 'select version from planning.stock_count where warehouse_id=$1';
    const versions = (scopes: string[]) =>
      db.command(
        { ...fixture, scopes },
        async (tx) => (await tx.query(select, [input.warehouseId])).rows,
      );
    expect(await versions(fixture.scopes)).toEqual([{ version: 1 }]);
    expect(await versions([other])).toEqual([]);
    await expect(
      db.command(fixture, (tx) => tx.query('update planning.stock_count set quantity=1')),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.command(fixture, (tx) => tx.query('delete from planning.stock_count')),
    ).rejects.toThrow(/permission denied/);
  });

  it('E06-S07 requires all three reads even for a counter', async () => {
    const { restricted, input } = await place();
    for (const missing of reads) {
      const client = await restricted([
        ...reads.filter((p) => p !== missing),
        'planning.stock:count',
      ]);
      for (const query of [list, detail, history, record]) {
        expect(
          (await client.send(query, query === record ? { input } : input)).errors?.[0]?.extensions
            ?.errorCode,
        ).toBe('core.forbidden');
      }
    }
  });

  it('E06-S07 rejects inaccurate quantities, blank reasons and stale units, preserving original observations', async () => {
    const { client, input, fixture } = await place();
    for (const change of [
      { quantity: '-1' },
      { quantity: '1.0000001' },
      { quantity: '1000000000000' },
      { quantity: 'NaN' },
      { reason: '  ' },
      { reason: 'a'.repeat(501) },
      { expectedVersion: -1 },
    ]) {
      expect(
        (await client.send(record, { input: { ...input, ...change } })).errors?.[0]?.extensions
          ?.code,
      ).toBe('BAD_USER_INPUT');
    }
    expect((await client.send(record, { input })).errors).toBeUndefined();
    await db.command(fixture, (tx) =>
      tx.query("update core.article set stock_unit='METRE' where id=$1", [input.articleId]),
    );
    expect(await client.send(detail, input)).toMatchObject({
      data: {
        planningManualStockItem: { stockUnit: 'METRE', quantity: null, version: 1, source: null },
      },
    });
    expect(
      (await client.send(record, { input: { ...input, expectedVersion: 1 } })).errors?.[0]
        ?.extensions?.errorCode,
    ).toBe('core.version_conflict');
    expect(await client.send(history, input)).toMatchObject({
      data: {
        planningStockCountHistory: { totalCount: 1, edges: [{ node: { stockUnit: 'PIECE' } }] },
      },
    });
    await db.command(fixture, (tx) =>
      tx.query('update core.warehouse set archived_at=now() where id=$1', [input.warehouseId]),
    );
    expect(await client.send(detail, input)).toMatchObject({
      data: { planningManualStockItem: null },
    });
    expect(
      (await client.send(record, { input: { ...input, stockUnit: 'METRE', expectedVersion: 1 } }))
        .errors?.[0]?.extensions?.code,
    ).toBe('NOT_FOUND');
  });
});
