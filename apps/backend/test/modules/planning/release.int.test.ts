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
import {
  type CommandContext,
  type CommandTransaction,
  createTestApp,
  given,
  gqlClient,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/** The context of a fixture write at `plant`. */
function fixtureAt(plant: string): CommandContext {
  return { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' };
}

const releaseMutation = `mutation ($input: PlanningReleaseProductionOrderInput!) {
  planningReleaseProductionOrder(input: $input) { id status version }
}`;

const ordersQuery = '{ planningProductionOrders { id status version } }';

type MaterialNode = { id: string; displayNumber: string; lines: { id: string }[] };
function materialNodes(result: { data?: unknown }) {
  const data = result.data as
    | { planningOrderMaterials: { edges: { node: MaterialNode }[] } }
    | undefined;
  return data?.planningOrderMaterials.edges.map((edge) => edge.node) ?? [];
}

describe('planningReleaseProductionOrder', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;

  beforeAll(async () => {
    testApp = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await testApp.app.listen(0, '127.0.0.1');
  });

  // Vitest runs the afterAll hooks of a block last registered first, so the app and its pool close
  // before useTestDatabase drops the database.
  afterAll(async () => {
    await testApp?.app.close();
  });

  /**
   * A GraphQL client for the test app, signed in as a user who holds every permission at `plant`,
   * that names `plant` in x-northmes-plant.
   */
  async function clientAt(plant: string) {
    if (!testApp) throw new Error('the test app did not start');
    const headers = await signInAt(testApp.app, db.ownerUrl, plant);
    return gqlClient(await testApp.app.getUrl(), { headers });
  }

  /** Writes a planned production order for 40 of a new article at `plant` and returns its id. */
  async function writeOrder(plant: string, number: string, withRouting = true): Promise<string> {
    const article = await givenArticle(db.ownerUrl, {
      code: `SH-${number}`,
      name: 'Shelf board',
      plants: [plant],
    });
    if (withRouting) {
      const { rows } = await db.command(fixtureAt(plant), (tx) =>
        tx.query<{ company_id: string }>('select company_id from core.plant where id=$1', [plant]),
      );
      const company = rows[0]?.company_id;
      if (!company) throw new Error('Missing fixture company');
      await db.command({ ...fixtureAt(plant), scopes: [company, plant] }, (tx) =>
        tx.query(
          `with route as (
          insert into core.routing(scope_id,article_id,article_edit_scope_id)
          values ($1,$2,$3) returning id
          ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit,retool_time_entry_value,retool_time_entry_unit,version)
          select $1,route.id,step.number,step.name,420,'PIECES_PER_HOUR',
            case when step.number=10 then 0 end, case when step.number=10 then 'MINUTE' end,3
          from route cross join (values (20,'Pack'),(10,'Saw')) step(number,name)`,
          [company, article, plant],
        ),
      );
    }
    const { rows } = await db.command(fixtureAt(plant), (tx) =>
      tx.query<{ id: string }>(
        `insert into planning.production_order (scope_id, number, article_id, quantity)
         values ($1, $2, $3, 40)
         returning id`,
        [plant, number, article],
      ),
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('the order insert returned no id');
    return id;
  }

  const link = `mutation ($input: PlanningLinkChildProductionOrderInput!) {
    planningLinkChildProductionOrder(input:$input) { id parentOrderId version }
  }`;
  const links = '{ planningProductionOrders { id parentOrderId version } }';

  for (const { action, permission, extra } of [
    {
      action: 'SetProductionOrderDeadline',
      permission: 'planning.productionOrder:update',
      extra: { deadlineDate: '2028-02-29' },
    },
    {
      action: 'ReleaseProductionOrder',
      permission: 'planning.productionOrder:release',
      extra: {},
    },
  ]) {
    const mutation = `planning${action}`;
    it(`DR7 ${mutation} requires order read access before changing or returning the order`, async () => {
      if (!testApp) throw new Error('the test app did not start');
      const {
        plants: [plant = ''],
        slugs: [slug = ''],
      } = await givenCompany(db.ownerUrl);
      const planner = await clientAt(plant);
      const parentOrderId = await writeOrder(plant, '1010', false);
      const { authorization } = await signIn(testApp.app, db.ownerUrl, [
        { scopeId: plant, permissions: [permission] },
      ]);
      const writer = gqlClient(await testApp.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': slug },
      });
      const document = `mutation ($input: Planning${action}Input!) {
        ${mutation}(input: $input) { version priority manualStockOrder parentOrderId parentOrder { id } }
      }`;
      async function change(client: typeof planner, number: string) {
        const id = await writeOrder(plant, number);
        expect(
          await planner.send(link, { input: { id, parentOrderId, expectedVersion: 1 } }),
        ).toMatchObject({ data: { planningLinkChildProductionOrder: { id, version: 2 } } });
        return client.send(document, { input: { id, expectedVersion: 2, ...extra } });
      }

      expect(await change(planner, '1011')).toMatchObject({
        data: {
          [mutation]: {
            version: 3,
            priority: null,
            manualStockOrder: false,
            parentOrderId,
            parentOrder: { id: parentOrderId },
          },
        },
      });
      expect.soft(await change(writer, '1012')).toMatchObject({
        data: null,
        errors: [
          { path: [mutation], extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } },
        ],
      });
      const { rows } = await db.command(fixtureAt(plant), (tx) =>
        tx.query(
          `select status, version, deadline_date, (select revision from planning.plant_plan_state) as revision
           from planning.production_order where number = '1012'`,
        ),
      );
      expect(rows).toEqual([{ status: 'planned', version: 2, deadline_date: null, revision: '3' }]);
    });
  }

  it('DR7 restricts linking to planners at the same plant and checks the child version', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const {
      plants: [plant = ''],
      slugs: [slug = ''],
    } = await givenCompany(db.ownerUrl);
    const id = await writeOrder(plant, '1001', false);
    const parentOrderId = await writeOrder(plant, '1002', false);
    const other = await writeOrder(given.plant(), '1003', false);
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const viewer = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const input = { id, parentOrderId, expectedVersion: 1 };
    const client = await clientAt(plant);
    const refusal = (errorCode: string) => ({ errors: [{ extensions: { errorCode } }] });
    expect(await viewer.send(link, { input })).toMatchObject(refusal('core.forbidden'));
    const writer = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:update'] },
    ]);
    const withoutRead = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization: writer.authorization, 'x-northmes-plant': slug },
    });
    expect(await withoutRead.send(link, { input })).toMatchObject(refusal('core.forbidden'));
    expect(
      await withoutRead.send(
        `query($id:ID!){
      planningOrderLinks(orderId:$id,parents:true,first:1){edges{node{id}}}
    }`,
        { id },
      ),
    ).toMatchObject(refusal('core.forbidden'));
    for (const invalid of [
      { id, expectedVersion: 1 },
      { ...input, clear: true },
    ]) {
      expect(await client.send(link, { input: invalid })).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    expect(await client.send(link, { input: { ...input, parentOrderId: other } })).toMatchObject(
      refusal('core.crossScopeReference'),
    );
    expect(await client.send(link, { input: { ...input, parentOrderId: id } })).toMatchObject(
      refusal('planning.production_order.link_cycle'),
    );
    expect(await client.send(link, { input })).toMatchObject({
      data: { planningLinkChildProductionOrder: { id, parentOrderId, version: 2 } },
    });
    expect(
      await client.send(link, { input: { id, clear: true, expectedVersion: 1 } }),
    ).toMatchObject(refusal('core.version_conflict'));
    expect(await viewer.send(links)).toMatchObject({
      data: {
        planningProductionOrders: [
          { id, parentOrderId, version: 2 },
          { id: parentOrderId, parentOrderId: null, version: 1 },
        ],
      },
    });
  });

  it('reads the updated parent after a sibling mutation changes its link', async () => {
    const plant = given.plant();
    const root = await writeOrder(plant, '1001', false);
    const parent = await writeOrder(plant, '1002', false);
    const first = await writeOrder(plant, '1003', false);
    const second = await writeOrder(plant, '1004', false);
    const client = await clientAt(plant);
    const result = await client.send(
      `mutation ($a: PlanningLinkChildProductionOrderInput!, $b: PlanningLinkChildProductionOrderInput!, $c: PlanningLinkChildProductionOrderInput!) {
        first: planningLinkChildProductionOrder(input: $a) { parentOrder { version parentOrderId } }
        middle: planningLinkChildProductionOrder(input: $b) { version }
        second: planningLinkChildProductionOrder(input: $c) { parentOrder { version parentOrderId } }
      }`,
      {
        a: { id: first, parentOrderId: parent, expectedVersion: 1 },
        b: { id: parent, parentOrderId: root, expectedVersion: 1 },
        c: { id: second, parentOrderId: parent, expectedVersion: 1 },
      },
    );
    expect(result).toMatchObject({
      data: {
        first: { parentOrder: { version: 1, parentOrderId: null } },
        middle: { version: 2 },
        second: { parentOrder: { version: 2, parentOrderId: root } },
      },
    });
  });

  it('DR7 keeps nested links, rejects descendants and revises the plan only on changes', async () => {
    const plant = given.plant();
    const root = await writeOrder(plant, '1001', false);
    const middle = await writeOrder(plant, '1002', false);
    const leaf = await writeOrder(plant, '1003', false);
    const client = await clientAt(plant);
    const change = (id: string, parentOrderId: string | null, expectedVersion = 1) =>
      client.send(link, {
        input: { id, expectedVersion, ...(parentOrderId ? { parentOrderId } : { clear: true }) },
      });
    expect(await change(middle, root)).toMatchObject({
      data: { planningLinkChildProductionOrder: { version: 2 } },
    });
    expect(await change(leaf, middle)).toMatchObject({
      data: { planningLinkChildProductionOrder: { version: 2 } },
    });
    expect(await change(root, leaf)).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.production_order.link_cycle' } }],
    });
    expect(await change(middle, root, 2)).toMatchObject({
      data: { planningLinkChildProductionOrder: { version: 2 } },
    });
    expect(
      await client.send(`{planningProductionOrders { number parentOrder { number } }}`),
    ).toMatchObject({
      data: {
        planningProductionOrders: [
          { number: '1001', parentOrder: null },
          { number: '1002', parentOrder: { number: '1001' } },
          { number: '1003', parentOrder: { number: '1002' } },
        ],
      },
    });
    expect(await change(middle, null, 2)).toMatchObject({
      data: { planningLinkChildProductionOrder: { version: 3, parentOrderId: null } },
    });
    expect(await client.send(links)).toMatchObject({
      data: {
        planningProductionOrders: [
          { id: root, parentOrderId: null, version: 1 },
          { id: middle, parentOrderId: null, version: 3 },
          { id: leaf, parentOrderId: middle, version: 2 },
        ],
      },
    });
    const result = await db.command(fixtureAt(plant), (tx) =>
      tx.query(`select revision, entity_version,data
      from planning.plant_plan_state join core.event using(scope_id)
      where event='planning.plan.revised' and entity_id=scope_id order by entity_version`),
    );
    expect(result.rows).toEqual(
      ['1', '2', '3'].map((entity_version) => ({
        revision: '3',
        entity_version,
        data: { changedJobOrderIds: null },
      })),
    );
  });

  it('DR7 pages direct children and searches eligible parents without descendants', async () => {
    const plant = given.plant();
    const root = await writeOrder(plant, 'A1', false);
    const first = await writeOrder(plant, 'A2', false);
    const second = await writeOrder(plant, 'A3', false);
    const leaf = await writeOrder(plant, 'A4', false);
    await writeOrder(plant, 'A5', false);
    await writeOrder(plant, 'B1', false);
    const hidden = await writeOrder(given.plant(), 'A6', false);
    const client = await clientAt(plant);
    for (const [id, parentOrderId] of [
      [first, root],
      [second, root],
      [leaf, first],
    ]) {
      expect(
        (await client.send(link, { input: { id, parentOrderId, expectedVersion: 1 } })).errors,
      ).toBeUndefined();
    }
    const query = `query($orderId:ID!,$parents:Boolean!,$after:String,$search:String){
      planningOrderLinks(orderId:$orderId,parents:$parents,first:1,after:$after,search:$search){
        totalCount edges{node{number}} pageInfo{endCursor hasNextPage}
      }
    }`;
    const page = (orderId: string, parents = false, after?: string, search?: string) =>
      client.send<{ planningOrderLinks: { pageInfo: { endCursor: string } } }>(query, {
        orderId,
        parents,
        after,
        search,
      });
    const result = await page(root);
    const expected = (number: string, hasNextPage: boolean, totalCount: number) => ({
      data: {
        planningOrderLinks: {
          totalCount,
          edges: [{ node: { number } }],
          pageInfo: { hasNextPage },
        },
      },
    });
    expect(result).toMatchObject(expected('A2', true, 2));
    expect(
      await page(root, false, result.data?.planningOrderLinks.pageInfo.endCursor),
    ).toMatchObject(expected('A3', false, 2));
    expect(await page(root, false, undefined, 'A3')).toMatchObject(expected('A3', false, 1));
    expect(await page(root, true)).toMatchObject(expected('A5', true, 2));
    expect(await page(root, true, undefined, 'A')).toMatchObject(expected('A5', false, 1));
    expect(await page(first, true, undefined, 'A')).toMatchObject(expected('A3', true, 2));
    for (const id of [hidden, randomUUID()]) {
      expect(await page(id, true)).toMatchObject({
        data: {
          planningOrderLinks: { totalCount: 0, edges: [], pageInfo: { hasNextPage: false } },
        },
      });
    }
  });

  it('DR7 commits just one of two concurrent opposite links', async () => {
    const plant = given.plant();
    const a = await writeOrder(plant, '1001', false);
    const b = await writeOrder(plant, '1002', false);
    const client = await clientAt(plant);
    const send = (id: string, parentOrderId: string) =>
      client.send(link, { input: { id, parentOrderId, expectedVersion: 1 } });
    const results = await Promise.all([send(a, b), send(b, a)]);
    const [child, parent] = results[0].data ? [a, b] : [b, a];
    expect(results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          data: {
            planningLinkChildProductionOrder: { id: child, parentOrderId: parent, version: 2 },
          },
        }),
        expect.objectContaining({
          errors: [
            expect.objectContaining({
              extensions: expect.objectContaining({
                errorCode: 'planning.production_order.link_cycle',
              }),
            }),
          ],
        }),
      ]),
    );
    expect((await client.send(links)).data).toEqual({
      planningProductionOrders: expect.arrayContaining([
        { id: child, parentOrderId: parent, version: 2 },
        { id: parent, parentOrderId: null, version: 1 },
      ]),
    });
  });

  it('pages operations and refuses oversized lines without loading unselected lines', async () => {
    const plant = given.plant();
    const orderId = await writeOrder(plant, 'M41');
    const client = await clientAt(plant);
    expect(
      (await client.send(releaseMutation, { input: { id: orderId, expectedVersion: 1 } })).errors,
    ).toBeUndefined();
    const read = (first: number, selection: string) =>
      client.send(
        `query($orderId:ID!){planningOrderMaterials(orderId:$orderId,first:${first}){pageInfo{hasNextPage} edges{node{${selection}}}}}`,
        { orderId },
      );
    expect((await read(1, 'displayNumber')).data?.planningOrderMaterials).toEqual({
      pageInfo: { hasNextPage: true },
      edges: [{ node: { displayNumber: 'M41.10' } }],
    });
    expect((await read(101, 'id')).errors?.length).toBe(1);
    expect((await read(0, 'id')).errors?.length).toBe(1);
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order_material
      (scope_id,production_order_operation_id,article_id,source_warehouse_id,quantity,created_by)
      select scope_id,id,uuidv7(),uuidv7(),1,uuidv7() from planning.production_order_operation
      cross join generate_series(1,101) where production_order_id=$1 and sequence=10`,
        [orderId],
      ),
    );
    expect(materialNodes(await read(2, 'id'))).toHaveLength(2);
    expect((await read(2, 'lines{id}')).errors?.[0]?.extensions?.errorCode).toBe(
      'planning.material_limit',
    );
    for (const size of [101, 0]) {
      const result = await read(2, `lines(first:${size}){id}`);
      expect(result.errors?.map((error) => error.extensions?.errorCode)).toEqual([
        'planning.material_limit',
        'planning.material_limit',
      ]);
    }
  });

  async function materialFixture(longRouting = false) {
    if (!testApp) throw new Error('Missing app');
    const {
      company,
      plants: [plant, other],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!plant || !other || !slug) throw new Error('Missing plants');
    const orderId = await writeOrder(plant, 'M40');
    if (longRouting)
      await db.command({ ...fixtureAt(plant), scopes: [company, plant] }, (tx) =>
        tx.query(
          `insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
       select scope_id,id,n*10,'Cut',60,'SECOND' from core.routing cross join generate_series(3,101) n
       where article_id=(select article_id from planning.production_order where id=$1)`,
          [orderId],
        ),
      );
    const { userId, authorization: writer } = await signIn(testApp.app, db.ownerUrl, [
      {
        scopeId: plant,
        permissions: [
          'planning.productionOrder:read',
          'planning.productionOrder:release',
          'planning.productionOrder:update',
          'core.article:read',
          'core.warehouse:read',
        ],
      },
    ]);
    const client = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization: writer, 'x-northmes-plant': slug },
    });
    const articleId = await givenArticle(db.ownerUrl, {
      code: 'RAW',
      name: 'Board',
      plants: [plant],
    });
    const unassigned = await givenArticle(db.ownerUrl, {
      code: 'OTHER',
      name: 'Other',
      plants: [other],
    });
    const sourceWarehouseId = randomUUID();
    const sibling = randomUUID();
    await db.command({ ...fixtureAt(plant), scopes: [company, plant, other] }, (tx) =>
      tx.query(
        `insert into core.warehouse(id,company_id,scope_id,scope_span,plant_id,code,name)
       select w.id,s.id,s.id,s.span,w.plant,w.code,'Stores' from core.scope s cross join
       (values ($2::uuid,$3::uuid,'A'),($4::uuid,$5::uuid,'B')) w(id,plant,code) where s.id=$1`,
        [company, sourceWarehouseId, plant, sibling, other],
      ),
    );
    expect(
      (await client.send(releaseMutation, { input: { id: orderId, expectedVersion: 1 } })).errors,
    ).toBeUndefined();
    const query = `query($orderId:ID!,$after:String){planningOrderMaterials(orderId:$orderId,first:100,after:$after){pageInfo{endCursor hasNextPage hasPreviousPage} edges{node{id version displayNumber editable lines{id articleId sourceWarehouseId quantity stockUnit note}}}}}`;
    const mutation = `mutation($input:PlanningChangeOrderMaterialInput!){planningChangeOrderMaterial(input:$input){id version}}`;
    const read = (after?: string) => client.send(query, { orderId, after });
    const initial = await read();
    expect(initial.errors).toBeUndefined();
    await db.command({ ...fixtureAt(plant), userId }, (tx) =>
      tx.query('insert into planning.draft(scope_id,owner_user_id) values($1,$2)', [plant, userId]),
    );
    const outside = await clientAt(other);
    expect((await outside.send(query, { orderId })).data?.planningOrderMaterials).toMatchObject({
      edges: [],
    });
    const [operation, second] = materialNodes(initial);
    if (!operation || !second) throw new Error('Missing operation');
    const id = operation.id;
    const input = {
      id,
      expectedVersion: 1,
      articleId,
      expectedStockUnit: 'PIECE',
      sourceWarehouseId,
      quantity: '2.000001',
      note: '  Cut  ',
    };
    return {
      input,
      mutation,
      query,
      read,
      initial,
      client,
      userId,
      plant,
      company,
      other,
      orderId,
      slug,
      second,
      outside,
      unassigned,
      sibling,
    };
  }

  it('E06-S07 requires the displayed unit on adds and article changes and rolls back stale edits', async () => {
    const { input, mutation, client, read, plant, company } = await materialFixture();
    const replacement = await givenArticle(db.ownerUrl, {
      code: 'ROLL',
      name: 'Paper',
      plants: [plant],
    });
    const change = (fields: Record<string, unknown>) =>
      client.send(mutation, { input: { ...input, ...fields } });
    const expectRefusal = async (fields: Record<string, unknown>) => {
      for (const expectedStockUnit of [undefined, 'PIECE']) {
        expect(
          (await change({ ...fields, expectedStockUnit })).errors?.[0]?.extensions?.errorCode,
        ).toBe('planning.material_unit_changed');
      }
    };
    await db.command({ ...fixtureAt(plant), scopes: [company, plant] }, (tx) =>
      tx.query("update core.article set stock_unit='METRE' where id=$1", [replacement]),
    );
    await expectRefusal({ articleId: replacement });
    expect((await change({})).errors).toBeUndefined();
    const materialId = materialNodes(await read())[0]?.lines[0]?.id;
    expect(materialId).toBeDefined();
    const edit = { materialId, expectedVersion: 2, articleId: replacement };
    await expectRefusal(edit);
    expect(materialNodes(await read())[0]).toMatchObject({
      version: 2,
      lines: [{ id: materialId, articleId: input.articleId }],
    });
    expect((await change({ ...edit, expectedStockUnit: 'METRE' })).errors).toBeUndefined();
    expect(materialNodes(await read())[0]).toMatchObject({
      version: 3,
      lines: [{ articleId: replacement, stockUnit: 'METRE' }],
    });
  });

  it.each(['PIECE', null])(
    'E06-S07 keeps the original material unit %s on a note edit until removal and re-addition',
    async (stockUnit) => {
      const { input, mutation, client, read, plant, company, orderId } = await materialFixture();
      const materialId = randomUUID();
      await db.command({ ...fixtureAt(plant), scopes: [company, plant] }, async (tx) => {
        await tx.query(
          `insert into planning.production_order_material
      (id,scope_id,production_order_operation_id,article_id,source_warehouse_id,quantity,created_by,stock_unit)
      values ($1,$2,$3,$4,$5,$6,uuidv7(),$7)`,
          [
            materialId,
            plant,
            input.id,
            input.articleId,
            input.sourceWarehouseId,
            input.quantity,
            stockUnit,
          ],
        );
        await tx.query("update core.article set stock_unit='METRE' where id=$1", [input.articleId]);
      });
      const viewer = await clientAt(plant);
      const readUnits = () =>
        client.send(
          `query($id:ID!,$orderId:ID!){
        planningOrderMaterials(orderId:$orderId){edges{node{lines(first:25,preview:true){stockUnit}}}}
        planningOrderMaterialLines(operationId:$id){edges{node{stockUnit}}}
      }`,
          { id: input.id, orderId },
        );
      expect((await readUnits()).data).toEqual({
        planningOrderMaterials: {
          edges: [{ node: { lines: [{ stockUnit }] } }, { node: { lines: [] } }],
        },
        planningOrderMaterialLines: { edges: [{ node: { stockUnit } }] },
      });
      const lines = async () =>
        (
          await viewer.send(
            `query($w:ID!,$a:ID!){
      planningStockRequirements(warehouseId:$w,articleId:$a){edges{node{quantity stockUnit}}}
    }`,
            { w: input.sourceWarehouseId, a: input.articleId },
          )
        ).data?.planningStockRequirements;
      if (stockUnit === null) {
        for (const change of [
          { quantity: '2.000002' },
          { articleId: randomUUID() },
          { sourceWarehouseId: randomUUID() },
        ]) {
          const refused = await client.send(mutation, {
            input: { ...input, materialId, ...change },
          });
          expect(refused.errors?.[0]?.extensions?.errorCode).toBe('planning.material_unit_unknown');
        }
      }
      expect(
        (
          await client.send(mutation, {
            input: { ...input, expectedStockUnit: undefined, materialId, note: 'Updated note' },
          })
        ).errors,
      ).toBeUndefined();
      expect(await lines()).toEqual({ edges: [{ node: { quantity: '2.000001', stockUnit } }] });
      const replacement = materialNodes(await read())[0]?.lines[0]?.id;
      expect(
        (
          await client.send(mutation, {
            input: { id: input.id, materialId: replacement, expectedVersion: 2, retire: true },
          })
        ).errors,
      ).toBeUndefined();
      expect(
        (
          await client.send(mutation, {
            input: { ...input, expectedStockUnit: 'METRE', quantity: '7', expectedVersion: 3 },
          })
        ).errors,
      ).toBeUndefined();
      expect(await lines()).toEqual({
        edges: [{ node: { quantity: '7.000000', stockUnit: 'METRE' } }],
      });
    },
  );

  it('E06-S07 exposes unstarted requirements once per material without treating them as actual stock', async () => {
    const { input, client, mutation, plant, outside, orderId, second, slug } =
      await materialFixture();
    const query = `query($warehouseId:ID!,$articleId:ID!){
      planningStockRequirements(warehouseId:$warehouseId,articleId:$articleId){
        totalCount edges{node{id orderId orderNumber operationId operationNumber stockUnit quantity requiredAt}}
      }
    }`;
    const args = { warehouseId: input.sourceWarehouseId, articleId: input.articleId };
    expect((await client.send(query, args)).errors?.[0]?.extensions?.errorCode).toBe(
      'core.forbidden',
    );
    if (!testApp) throw new Error('Missing app');
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      {
        scopeId: plant,
        permissions: ['core.article:read', 'core.warehouse:read', 'planning.stock:read'],
      },
    ]);
    const stockReader = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    expect((await stockReader.send(query, args)).errors?.[0]?.extensions?.errorCode).toBe(
      'core.forbidden',
    );
    const reader = await clientAt(plant);
    expect((await client.send(mutation, { input })).errors).toBeUndefined();
    await db.command(fixtureAt(plant), async (tx) => {
      await tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity,split_number) values($1,$2,1,2)`,
        [plant, input.id],
      );
      await tx.query(
        `insert into planning.production_order_material
        (scope_id,production_order_operation_id,article_id,source_warehouse_id,quantity,created_by)
        values ($1,$2,$3,$4,3,uuidv7())`,
        [plant, second.id, input.articleId, input.sourceWarehouseId],
      );
    });
    expect(await outside.send(query, args)).toMatchObject({
      data: { planningStockRequirements: { totalCount: 0, edges: [] } },
    });
    expect(await reader.send(query, args)).toMatchObject({
      data: {
        planningStockRequirements: {
          totalCount: 2,
          edges: [
            {
              node: {
                orderId,
                orderNumber: 'M40',
                operationId: input.id,
                operationNumber: 'M40.10',
                quantity: '2.000001',
                stockUnit: 'PIECE',
                requiredAt: null,
              },
            },
            {
              node: {
                operationId: second.id,
                quantity: '3.000000',
                stockUnit: null,
                requiredAt: null,
              },
            },
          ],
        },
      },
    });
    const equipmentId = randomUUID();
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `with grp as (
        insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
        select company_id,id,span,'G','Saws','palette-1','set' from core.scope where id=$1
        returning id,scope_id,scope_span,company_id
      ) insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id)
        select $2,company_id,scope_id,scope_span,'S','Saw',id from grp`,
        [plant, equipmentId],
      ),
    );
    const place = (splitNumber: number | null) =>
      db.command(fixtureAt(plant), (tx) =>
        tx.query(
          `update planning.job_order set equipment_id=$1,
        setup_start_at=case when split_number=2 then timestamptz '2027-02-01 08:00Z' else timestamptz '2027-02-01 09:00Z' end,
        run_start_at='2027-02-01 09:00Z',end_at='2027-02-01 10:00Z',
        cycle_time_entry_value=600,cycle_time_entry_unit='SECOND',cycle_time_s=600,
        pieces_per_cycle=1,cycles_per_piece=1,retool_time_s=0,fixed_time_s=0,planning_factor=1,planned_run_s=3600
        where production_order_operation_id=$2 and split_number is not distinct from $3`,
          [equipmentId, input.id, splitNumber],
        ),
      );
    expect((await place(null)).rowCount).toBe(1);
    expect((await reader.send(query, args)).data?.planningStockRequirements).toMatchObject({
      totalCount: 2,
      edges: [
        { node: { operationId: input.id, requiredAt: null } },
        { node: { operationId: second.id, requiredAt: null } },
      ],
    });
    expect((await place(2)).rowCount).toBe(1);
    expect(await reader.send(query, args)).toMatchObject({
      data: {
        planningStockRequirements: {
          edges: [
            { node: { operationId: input.id, requiredAt: '2027-02-01T08:00:00.000Z' } },
            { node: { requiredAt: null } },
          ],
        },
      },
    });
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity,status) values($1,$2,1,'active')`,
        [plant, input.id],
      ),
    );
    expect(await reader.send(query, args)).toMatchObject({
      data: {
        planningStockRequirements: { totalCount: 1, edges: [{ node: { operationId: second.id } }] },
      },
    });
  });

  it('keeps the 101st released operation editable across cursor reads and changes', async () => {
    const { initial, read, input, client, mutation } = await materialFixture(true);
    expect(materialNodes(initial).map((node) => node.displayNumber)).toEqual(
      Array.from({ length: 100 }, (_, i) => `M40.${(i + 1) * 10}`),
    );
    if (!initial.data) throw new Error('Missing first material page');
    const { pageInfo } = initial.data.planningOrderMaterials as {
      pageInfo: { endCursor: string; hasNextPage: boolean };
    };
    expect(pageInfo.hasNextPage).toBe(true);
    expect(pageInfo.endCursor).toBeTruthy();
    const tail = await read(pageInfo.endCursor);
    expect(tail.data?.planningOrderMaterials).toMatchObject({
      pageInfo: { hasNextPage: false, hasPreviousPage: true },
      edges: [{ node: { displayNumber: 'M40.1010', editable: true, lines: [] } }],
    });
    const id = materialNodes(tail)[0]?.id;
    expect((await client.send(mutation, { input: { ...input, id } })).errors).toBeUndefined();
    expect(materialNodes(await read(pageInfo.endCursor))).toMatchObject([
      { id, version: 2, lines: [{ quantity: '2.000001' }] },
    ]);
    expect(materialNodes(await read())).toEqual(materialNodes(initial));
    expect((await read('bad cursor')).errors?.[0]?.extensions?.errorCode).toBe(
      'core.list.invalid_cursor',
    );
  });

  const linesQuery = `query($operationId:ID!, $first:Int, $after:String, $before:String) {
    planningOrderMaterialLines(operationId:$operationId, first:$first, after:$after, before:$before) {
      totalCount
      pageInfo { endCursor startCursor hasNextPage hasPreviousPage }
      edges { node { id articleCode warehouseCode quantity note } }
    }
  }`;

  it('#1196 adds, pages and retires the 101st active line on one operation', async () => {
    const { input, mutation, client, plant, outside, second, orderId } = await materialFixture();
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order_material
      (scope_id,production_order_operation_id,article_id,source_warehouse_id,quantity,created_by)
      select $1,$2,$3,$4,1,uuidv7() from generate_series(1,100)`,
        [plant, input.id, input.articleId, input.sourceWarehouseId],
      ),
    );
    expect(await client.send(mutation, { input })).toMatchObject({
      data: { planningChangeOrderMaterial: { version: 2 } },
    });
    const operationId = input.id;
    const summary = await client.send(
      'query($orderId:ID!){planningOrderMaterials(orderId:$orderId){edges{node{id hasMaterials lines(first:25,preview:true){id}}}}}',
      { orderId },
    );
    expect(summary.data?.planningOrderMaterials).toMatchObject({
      edges: [
        { node: { id: operationId, hasMaterials: true, lines: null } },
        { node: { id: second.id, hasMaterials: false, lines: [] } },
      ],
    });
    const page = async (args: object) => {
      const result = await client.send(linesQuery, { operationId, ...args });
      expect(result.errors).toBeUndefined();
      return result.data?.planningOrderMaterialLines as {
        pageInfo: { endCursor: string; startCursor: string };
        edges: { node: { id: string } }[];
      };
    };
    const first = await page({ first: 100 });
    expect(first).toMatchObject({ totalCount: 101 });
    expect(first.edges).toHaveLength(100);
    expect(first.pageInfo).toMatchObject({ hasNextPage: true, hasPreviousPage: false });
    const after = first.pageInfo.endCursor;
    const tail = await page({ after });
    expect(tail).toMatchObject({
      pageInfo: { hasNextPage: false, hasPreviousPage: true },
      edges: [
        { node: { articleCode: 'RAW', warehouseCode: 'A', quantity: '2.000001', note: 'Cut' } },
      ],
    });
    expect((await page({ before: tail.pageInfo.startCursor })).edges).toEqual(
      first.edges.slice(-25),
    );
    expect((await page({ operationId: second.id })).edges).toEqual([]);
    expect((await outside.send(linesQuery, { operationId })).data).toEqual({
      planningOrderMaterialLines: { edges: [], pageInfo: expect.any(Object), totalCount: 0 },
    });
    for (const size of [0, 101]) {
      expect(
        (await client.send(linesQuery, { operationId, first: size })).errors?.[0]?.extensions
          ?.errorCode,
      ).toBe('core.list.bad_argument');
    }
    const materialId = tail.edges[0]?.node.id;
    expect(
      await client.send(mutation, {
        input: { id: operationId, materialId, retire: true, expectedVersion: 2 },
      }),
    ).toMatchObject({ data: { planningChangeOrderMaterial: { version: 3 } } });
    expect(await page({ after })).toMatchObject({ edges: [], totalCount: 100 });
  });

  const reads = ['planning.productionOrder:read', 'core.article:read', 'core.warehouse:read'];
  it.each(reads)(
    '#1196 denies both material queries and current and stale writes without %s',
    async (missing) => {
      if (!testApp) throw new Error('Missing app');
      const { input, mutation, query, orderId, client, plant, slug } = await materialFixture();
      const { authorization } = await signIn(testApp.app, db.ownerUrl, [
        {
          scopeId: plant,
          permissions: [
            'planning.productionOrder:update',
            ...reads.filter((permission) => permission !== missing),
          ],
        },
      ]);
      const denied = gqlClient(await testApp.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': slug },
      });
      const forbidden = { code: 'FORBIDDEN', errorCode: 'core.forbidden' };
      expect((await denied.send(mutation, { input })).errors?.[0]?.extensions).toMatchObject(
        forbidden,
      );
      expect((await client.send(mutation, { input })).errors).toBeUndefined();
      expect((await denied.send(mutation, { input })).errors?.[0]?.extensions).toMatchObject(
        forbidden,
      );
      expect((await denied.send(query, { orderId })).errors?.[0]?.extensions).toMatchObject(
        forbidden,
      );
      expect(
        (await denied.send(linesQuery, { operationId: input.id })).errors?.[0]?.extensions,
      ).toMatchObject(forbidden);
    },
  );

  // Hold the blocker until PostgreSQL confirms the wait, or the competing write finishes early.
  async function waitForBlockedWriter(
    tx: CommandTransaction,
    write: Promise<unknown>,
    blocker?: number,
  ) {
    let finished = false;
    const done = () => {
      finished = true;
    };
    void write.then(done, done);
    const deadline = Date.now() + 5000;
    while (!finished && Date.now() < deadline) {
      await tx.query('select pg_stat_clear_snapshot()');
      const result = await tx.query<{ pid: number }>(
        `select pid from pg_stat_activity where datname=current_database()
         and coalesce($1::int,pg_backend_pid())=any(pg_blocking_pids(pid))`,
        [blocker ?? null],
      );
      if (result.rows[0]) return result.rows[0].pid;
    }
    throw new Error(finished ? 'Writer finished without waiting' : 'Missing database wait');
  }

  it.each(['archive', 'unassignment'])(
    '#1196 holds the article against %s while a material change waits for the warehouse',
    async (kind) => {
      const { input, mutation, client, read, plant, company } = await materialFixture();
      const scope = { ...fixtureAt(plant), scopes: [company, plant] };
      const { save, change } = await db.command(scope, async (tx) => {
        await tx.query('update core.warehouse set archived_at=now() where id=$1', [
          input.sourceWarehouseId,
        ]);
        const save = client.send(mutation, { input });
        const material = await waitForBlockedWriter(tx, save);
        const change = db.command(scope, (writer) =>
          writer.query(
            kind === 'archive'
              ? 'update core.article set archived_at=now() where id=$1'
              : 'delete from core.article_plant where article_id=$1',
            [input.articleId],
          ),
        );
        await waitForBlockedWriter(tx, change, material);
        await tx.query('update core.warehouse set archived_at=null where id=$1', [
          input.sourceWarehouseId,
        ]);
        return { save, change };
      });
      expect((await change).rowCount).toBe(1);
      expect((await save).errors).toBeUndefined();
      expect(materialNodes(await read())[0]).toMatchObject({
        version: 2,
        lines: [{ articleId: input.articleId }],
      });
    },
  );

  it.each([
    'warehouse remap',
    'warehouse archive',
    'article archive',
    'article unit change',
    'plant unassignment',
    'removal of all plants',
  ])('waits for a concurrent %s and validates the committed reference', async (kind) => {
    const { input, mutation, client, read, plant, company, other } = await materialFixture();
    const scope = { ...fixtureAt(plant), scopes: [company, plant, other] };
    if (kind === 'removal of all plants') {
      await db.command(scope, async (tx) => {
        await tx.query('delete from core.article_plant where article_id=$1', [input.articleId]);
        await tx.query('update core.article set all_plants=true, edit_scope_id=$2 where id=$1', [
          input.articleId,
          company,
        ]);
      });
    }
    const { pending } = await db.command(scope, async (tx) => {
      if (kind === 'article archive')
        await tx.query('update core.article set archived_at=now() where id=$1', [input.articleId]);
      else if (kind === 'article unit change')
        await tx.query("update core.article set stock_unit='METRE' where id=$1", [input.articleId]);
      else if (kind === 'plant unassignment')
        await tx.query('delete from core.article_plant where article_id=$1', [input.articleId]);
      else if (kind === 'removal of all plants')
        await tx.query('update core.article set all_plants=false where id=$1', [input.articleId]);
      else if (kind === 'warehouse archive')
        await tx.query('update core.warehouse set archived_at=now() where id=$1', [
          input.sourceWarehouseId,
        ]);
      else
        await tx.query('update core.warehouse set plant_id=$2 where id=$1', [
          input.sourceWarehouseId,
          other,
        ]);
      const pending = client.send(mutation, { input });
      await waitForBlockedWriter(tx, pending);
      return { pending };
    });
    const error = (await pending).errors?.[0]?.extensions;
    if (kind.startsWith('warehouse')) expect(error?.code).toBe('BAD_USER_INPUT');
    else if (kind === 'article unit change')
      expect(error?.errorCode).toBe('planning.material_unit_changed');
    else expect(error?.errorCode).toBe('core.article_not_assigned');
    expect(materialNodes(await read())).toMatchObject([{ version: 1, lines: [] }, { lines: [] }]);
  });

  it('keeps material totals on the released operation and rejects stale, unauthorized and started changes', async () => {
    if (!testApp) throw new Error('Missing app');
    const {
      input,
      mutation,
      query,
      read,
      initial,
      client,
      userId,
      plant,
      company,
      orderId,
      slug,
      second,
      outside,
      unassigned,
      sibling,
    } = await materialFixture();
    const { id, articleId, sourceWarehouseId } = input;
    const change = (fields: object) => client.send(mutation, { input: fields });
    const { authorization: reader } = await signIn(testApp.app, db.ownerUrl, [
      {
        scopeId: plant,
        permissions: ['planning.productionOrder:read', 'core.article:read', 'core.warehouse:read'],
      },
    ]);
    const readOnly = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization: reader, 'x-northmes-plant': slug },
    });
    expect((await readOnly.send(query, { orderId })).data).toEqual(initial.data);
    expect((await readOnly.send(mutation, { input })).errors?.[0]?.extensions?.code).toBe(
      'FORBIDDEN',
    );
    expect((await outside.send(mutation, { input })).errors?.[0]?.extensions?.code).toBe(
      'NOT_FOUND',
    );
    for (const invalid of [
      { sourceWarehouseId: sibling },
      { articleId: unassigned },
      { expectedStockUnit: 'BOX' },
      { quantity: '0' },
      { quantity: '1.0000001' },
    ]) {
      expect((await change({ ...input, ...invalid })).errors?.length).toBe(1);
    }
    expect(await change(input)).toMatchObject({
      data: { planningChangeOrderMaterial: { id, version: 2 } },
    });
    expect((await change(input)).errors?.[0]?.extensions?.errorCode).toBe('core.version_conflict');
    await db.command({ ...fixtureAt(plant), scopes: [company, plant] }, (tx) =>
      tx.query('update core.warehouse set archived_at=now() where id=$1', [sourceWarehouseId]),
    );
    expect((await change({ ...input, expectedVersion: 2 })).errors?.length).toBe(1);
    await db.command({ ...fixtureAt(plant), scopes: [company, plant] }, (tx) =>
      tx.query('update core.warehouse set archived_at=null where id=$1', [sourceWarehouseId]),
    );
    const saved = await read();
    expect(materialNodes(saved)).toMatchObject([
      {
        displayNumber: 'M40.10',
        lines: [{ articleId, sourceWarehouseId, quantity: '2.000001', note: 'Cut' }],
      },
      { lines: [] },
    ]);
    const materialId = materialNodes(saved)[0]?.lines[0]?.id;
    expect(
      (await change({ ...input, id: second.id, materialId })).errors?.[0]?.extensions?.code,
    ).toBe('NOT_FOUND');
    // A replacement can reach an API host whose clock runs behind the first host.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() - 60_000);
      expect(
        await change({ ...input, materialId, expectedVersion: 2, quantity: '3', note: undefined }),
      ).toMatchObject({ data: { planningChangeOrderMaterial: { version: 3 } } });
    } finally {
      vi.useRealTimers();
    }
    await db.command({ ...fixtureAt(plant), userId }, async (tx) => {
      const history = await tx.query(
        `select previous.created_at <= previous.retired_at as chronological,
                previous.retired_at = replacement.created_at as same_edit,
                replacement.created_at = op.materials_changed_at as same_revision
           from planning.production_order_material previous
           join planning.production_order_material replacement on replacement.supersedes_id = previous.id
           join planning.production_order_operation op on op.id = replacement.production_order_operation_id
          where previous.id = $1`,
        [materialId],
      );
      expect(history.rows).toEqual([{ chronological: true, same_edit: true, same_revision: true }]);
    });
    const edited = await read();
    expect(materialNodes(edited)).toMatchObject([
      { lines: [{ quantity: '3.000000', note: null }] },
      { lines: [] },
    ]);
    const replacement = materialNodes(edited)[0]?.lines[0]?.id;
    expect(replacement).not.toBe(materialId);
    expect(
      (await change({ id, materialId, expectedVersion: 3, retire: true })).errors?.[0]?.extensions
        ?.code,
    ).toBe('NOT_FOUND');
    expect(
      await change({ id, materialId: replacement, expectedVersion: 3, retire: true }),
    ).toMatchObject({
      data: { planningChangeOrderMaterial: { version: 4 } },
    });
    expect(materialNodes(await read())).toMatchObject([{ lines: [] }, { lines: [] }]);
    await db.command({ ...fixtureAt(plant), userId }, async (tx) => {
      expect((await tx.query('select version from planning.draft')).rows).toEqual([{ version: 1 }]);
      expect((await tx.query('select revision from planning.plant_plan_state')).rows).toEqual([
        { revision: '1' },
      ]);
      expect(
        (
          await tx.query(
            'select quantity, note, supersedes_id, retired_at is not null and retired_by=created_by as retired from planning.production_order_material order by quantity',
          )
        ).rows,
      ).toEqual([
        { quantity: '2.000001', note: 'Cut', supersedes_id: null, retired: true },
        { quantity: '3.000000', note: null, supersedes_id: materialId, retired: true },
      ]);
      expect((await tx.query('select version from planning.job_order')).rows).toEqual([
        { version: 1 },
        { version: 1 },
      ]);
      await tx.query(
        "insert into planning.job_order(scope_id,production_order_operation_id,quantity,status) values($1,$2,1,'active')",
        [plant, id],
      );
    });
    expect(
      (await change({ ...input, expectedVersion: 4 })).errors?.[0]?.extensions?.errorCode,
    ).toBe('planning.material_started');
  });

  it('refuses release without a routing and leaves the order available for setup', async () => {
    const plant = given.plant();
    const id = await writeOrder(plant, '6701', false);
    const client = await clientAt(plant);
    expect(await client.send(releaseMutation, { input: { id, expectedVersion: 1 } })).toMatchObject(
      {
        errors: [
          {
            extensions: {
              code: 'PRECONDITION',
              errorCode: 'planning.production_order.routing_required',
            },
          },
        ],
      },
    );
    expect(await client.send(ordersQuery)).toMatchObject({
      data: { planningProductionOrders: [{ id, status: 'planned', version: 1 }] },
    });
    const state = () =>
      db.command(fixtureAt(plant), (tx) =>
        tx.query(`select (select revision from planning.plant_plan_state) as revision,
        (select count(*) from planning.production_order_operation) as operations,
        (select count(*) from planning.job_order) as jobs`),
      );
    expect((await state()).rows).toEqual([{ revision: null, operations: '0', jobs: '0' }]);
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id, article_id, article_edit_scope_id)
      select p.company_id, ap.article_id, p.id from core.article_plant ap
      join core.plant p on p.id=ap.plant_id where p.id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
      select scope_id,id,10,'Saw',60,'SECOND' from route`,
      [plant],
    );
    expect(await client.send(releaseMutation, { input: { id, expectedVersion: 1 } })).toMatchObject(
      {
        data: { planningReleaseProductionOrder: { id, status: 'released', version: 2 } },
      },
    );
    expect((await state()).rows).toEqual([{ revision: '1', operations: '1', jobs: '1' }]);
  });

  it('E02-S04 planningReleaseProductionOrder sets the order to released and bumps its version', async () => {
    const plant = given.plant();
    const id = await writeOrder(plant, '6501');
    const client = await clientAt(plant);

    const answer = await client.send(releaseMutation, { input: { id, expectedVersion: 1 } });

    expect(answer).toEqual({
      status: 200,
      data: { planningReleaseProductionOrder: { id, status: 'released', version: 2 } },
    });
    expect(await client.send(ordersQuery)).toEqual({
      status: 200,
      data: { planningProductionOrders: [{ id, status: 'released', version: 2 }] },
    });
  });

  it('E07-S01 a deadline edit and a release each advance the plant revision once', async () => {
    const plant = given.plant();
    const id = await writeOrder(plant, '6510');
    const client = await clientAt(plant);
    const edit = await client.send(
      `mutation ($input: PlanningSetProductionOrderDeadlineInput!) {
        planningSetProductionOrderDeadline(input: $input) { version }
      }`,
      { input: { id, expectedVersion: 1, deadlineDate: '2028-02-29' } },
    );
    expect(edit.data).toEqual({ planningSetProductionOrderDeadline: { version: 2 } });
    const release = (expectedVersion: number) =>
      client.send(releaseMutation, { input: { id, expectedVersion } });
    expect((await release(2)).data).toMatchObject({
      planningReleaseProductionOrder: { status: 'released', version: 3 },
    });
    expect((await release(3)).errors?.[0]?.extensions).toMatchObject({ code: 'PRECONDITION' });
    const revision = await db.command(fixtureAt(plant), (tx) =>
      tx.query('select revision from planning.plant_plan_state'),
    );
    expect(revision.rows).toEqual([{ revision: '2' }]);
  });

  it('distinguishes a historic release without a snapshot from a planned order and a new release', async () => {
    const plant = given.plant();
    const old = await writeOrder(plant, '6801');
    const fresh = await writeOrder(plant, '6802');
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(`update planning.production_order set status='released' where id=$1`, [old]),
    );
    const client = await clientAt(plant);
    const history = '{ planningProductionOrders { id version routingSnapshotStatus } }';
    const missing = { id: old, version: 2, routingSnapshotStatus: 'missing' };
    expect(await client.send(history)).toEqual({
      status: 200,
      data: {
        planningProductionOrders: [
          missing,
          { id: fresh, version: 1, routingSnapshotStatus: 'pending' },
        ],
      },
    });
    expect(
      await client.send(releaseMutation, { input: { id: fresh, expectedVersion: 1 } }),
    ).toMatchObject({
      data: { planningReleaseProductionOrder: { status: 'released' } },
    });
    expect(await client.send(history)).toEqual({
      status: 200,
      data: {
        planningProductionOrders: [
          missing,
          { id: fresh, version: 2, routingSnapshotStatus: 'recorded' },
        ],
      },
    });
    const { rows } = await db.command(fixtureAt(plant), (tx) =>
      tx.query('select revision from planning.plant_plan_state'),
    );
    expect(rows).toEqual([{ revision: '1' }]);
  });

  it('shows machines added after release only to readers with routing and equipment access', async () => {
    if (!testApp) throw new Error('Missing host');
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const id = await writeOrder(plant, '6704');
    const client = await clientAt(plant);
    await client.send(releaseMutation, { input: { id, expectedVersion: 1 } });
    const query = `query ($id:ID!){planningJobOrders(productionOrderId:$id,first:10){
      edges{node{sourceOperationId cycleTime eligibleEquipmentIds assignments{equipmentId piecesPerCycle}}}
    }}`;
    const rates = `query ($id:ID!){planningGanttAssignments(orderIds:[$id],first:10){
      equipmentId routingOperationId cycleTime retoolTime piecesPerCycle cyclesPerPiece
    }}`;
    expect((await client.send(rates, { id })).errors).toBeUndefined();
    const gantt = `query ($id:ID!){planningGanttJobs(orderIds:[$id],first:10){
      eligibleEquipmentIds operation{piecesPerCycle} cycleTimeEntryValue cycleTimeEntryUnit
    }}`;
    for (const key of ['core.routing:read', 'core.equipment:read']) {
      const { authorization } = await signIn(testApp.app, db.ownerUrl, [
        { scopeId: plant, permissions: ['planning.productionOrder:read', key] },
      ]);
      const reader = gqlClient(await testApp.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': slug },
      });
      expect((await reader.send(query, { id })).errors?.[0]?.extensions).toMatchObject({
        code: 'FORBIDDEN',
      });
      expect((await reader.send(rates, { id })).errors?.[0]?.extensions).toMatchObject({
        code: 'FORBIDDEN',
      });
      expect((await reader.send(gantt, { id })).errors?.[0]?.extensions).toMatchObject({
        code: 'FORBIDDEN',
      });
      expect(await reader.send(gantt.replace('eligibleEquipmentIds', ''), { id })).toMatchObject({
        data: {
          planningGanttJobs: [
            {
              operation: { piecesPerCycle: '1.000000' },
              cycleTimeEntryValue: 420,
              cycleTimeEntryUnit: 'PIECES_PER_HOUR',
            },
            {},
          ],
        },
      });
    }
    const before = await client.send<{
      planningJobOrders: { edges: { node: { sourceOperationId: string } }[] };
    }>(query, { id });
    expect(before).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [{ node: { assignments: [] } }, { node: { assignments: [] } }],
        },
      },
    });
    const routingOperationId = before.data?.planningJobOrders.edges[0]?.node.sourceOperationId;
    const groupId = randomUUID();
    const equipmentId = randomUUID();
    await client.send(
      `mutation($input:CoreCreateEquipmentGroupInput!){coreCreateEquipmentGroup(input:$input){id}}`,
      { input: { id: groupId, code: 'SAW', name: 'Saws', scope: 'plant' } },
    );
    await client.send(
      `mutation($input:CoreCreateEquipmentInput!){coreCreateEquipment(input:$input){id}}`,
      { input: { id: equipmentId, groupId, code: 'S1', name: 'Saw 1' } },
    );
    expect(
      await client.send(
        `mutation($input:CoreAddOperationEquipmentInput!){coreAddOperationEquipment(input:$input){id}}`,
        {
          input: {
            id: randomUUID(),
            routingOperationId,
            equipmentId,
            isDefault: true,
            piecesPerCycle: '2',
          },
        },
      ),
    ).toMatchObject({ data: { coreAddOperationEquipment: { id: expect.any(String) } } });
    expect(await client.send(query, { id })).toMatchObject({
      data: {
        planningJobOrders: {
          edges: [
            {
              node: {
                cycleTime: 3600 / 420,
                eligibleEquipmentIds: [equipmentId],
                assignments: [{ equipmentId, piecesPerCycle: '2.000000' }],
              },
            },
            { node: { assignments: [] } },
          ],
        },
      },
    });
    expect(await client.send(rates, { id })).toMatchObject({
      data: {
        planningGanttAssignments: [{ routingOperationId, equipmentId, piecesPerCycle: '2.000000' }],
      },
    });
    expect(await client.send(gantt, { id })).toMatchObject({
      data: {
        planningGanttJobs: [{ eligibleEquipmentIds: [equipmentId] }, { eligibleEquipmentIds: [] }],
      },
    });
    await queryAsCore(db.ownerUrl, 'update core.equipment set is_plannable=false where id=$1', [
      equipmentId,
    ]);
    expect(await client.send(gantt, { id })).toMatchObject({
      data: { planningGanttJobs: [{ eligibleEquipmentIds: [] }, { eligibleEquipmentIds: [] }] },
    });
  });

  it('keeps the release rates and one unplaced job per operation after the company edits its routing', async () => {
    const plant = given.plant();
    const id = await writeOrder(plant, '6702');
    const client = await clientAt(plant);
    expect(await client.send(releaseMutation, { input: { id, expectedVersion: 1 } })).toMatchObject(
      {
        data: { planningReleaseProductionOrder: { status: 'released' } },
      },
    );
    const changed = await queryAsCore<{ id: string; operation_number: number }>(
      db.ownerUrl,
      `update core.routing_operation set cycle_time_entry_value=840,pieces_per_cycle=3,oee_target_ratio=0.8
       where routing_id in (select r.id from core.routing r join core.article_plant ap on ap.article_id=r.article_id where ap.plant_id=$1)
       returning id,operation_number`,
      [plant],
    );
    expect(changed).toHaveLength(2);
    const jobs = `query ($id:ID!) {
      planningJobOrders(productionOrderId:$id,first:10) {
        totalCount edges { node {
          displayNumber name status equipmentId quantity sourceOperationVersion cycleTime
          operationStatus cycleTimeEntry {value unit} retoolTimeEntry {value unit}
          operation { quantity piecesPerCycle cyclesPerPiece oeeTargetRatio sendAheadQuantity }
        } }
      }
    }`;
    expect(await client.send(jobs, { id })).toEqual({
      status: 200,
      data: {
        planningJobOrders: {
          totalCount: 2,
          edges: ['Saw', 'Pack'].map((name, index) => ({
            node: {
              name,
              displayNumber: `6702.${(index + 1) * 10}`,
              status: 'planned',
              equipmentId: null,
              quantity: '40.000000',
              sourceOperationVersion: 3,
              operation: {
                quantity: '40.000000',
                piecesPerCycle: '1.000000',
                cyclesPerPiece: '1.000000',
                oeeTargetRatio: null,
                sendAheadQuantity: '0.000000',
              },
              cycleTime: 3600 / 420,
              operationStatus: 'registered',
              cycleTimeEntry: { value: 420, unit: 'PIECES_PER_HOUR' },
              retoolTimeEntry: index === 0 ? { value: 0, unit: 'MINUTE' } : null,
            },
          })),
        },
      },
    });
    const other = await clientAt(given.plant());
    expect(await other.send(jobs, { id })).toEqual({
      status: 200,
      data: { planningJobOrders: { totalCount: 0, edges: [] } },
    });
    const { rows } = await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `select op.source_operation_id,op.source_operation_version,op.display_number,op.cycle_time_s,
              job.quantity,job.status,job.equipment_id,job.setup_start_at
         from planning.production_order_operation op join planning.job_order job on job.production_order_operation_id=op.id
        where op.production_order_id=$1 order by op.sequence`,
        [id],
      ),
    );
    expect(rows).toEqual(
      [10, 20].map((number) => ({
        source_operation_id: changed.find((op) => op.operation_number === number)?.id,
        source_operation_version: 3,
        display_number: `6702.${number}`,
        cycle_time_s: 3600 / 420,
        quantity: '40.000000',
        status: 'planned',
        equipment_id: null,
        setup_start_at: null,
      })),
    );
    await expect(
      db.command(fixtureAt(plant), (tx) => tx.query('delete from planning.job_order')),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('E02-S04 releasing an order that is not planned returns a DomainError and changes nothing', async () => {
    const plant = given.plant();
    const id = await writeOrder(plant, '6502');
    const client = await clientAt(plant);
    await client.send(releaseMutation, { input: { id, expectedVersion: 1 } });

    const answer = await client.send(releaseMutation, { input: { id, expectedVersion: 2 } });

    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: 'Production order 6502 is released, and only a planned order can be released',
          path: ['planningReleaseProductionOrder'],
          extensions: {
            code: 'PRECONDITION',
            errorCode: 'planning.production_order.not_planned',
          },
        },
      ],
    });
    expect(await client.send(ordersQuery)).toEqual({
      status: 200,
      data: { planningProductionOrders: [{ id, status: 'released', version: 2 }] },
    });
  });

  it('E02-S04 releasing an order at another plant returns NOT_FOUND without an errorCode and leaves it planned', async () => {
    const plant = given.plant();
    const otherPlant = given.plant();
    const id = await writeOrder(otherPlant, '6503');

    const answer = await (await clientAt(plant)).send(releaseMutation, {
      input: { id, expectedVersion: 1 },
    });

    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: `Production order ${id} was not found`,
          path: ['planningReleaseProductionOrder'],
          extensions: { code: 'NOT_FOUND' },
        },
      ],
    });
    expect(answer.errors?.[0]?.extensions).not.toHaveProperty('errorCode');
    expect(await (await clientAt(otherPlant)).send(ordersQuery)).toEqual({
      status: 200,
      data: { planningProductionOrders: [{ id, status: 'planned', version: 1 }] },
    });
  });

  it('E05-S01 releasing an order with a stale expectedVersion returns core.version_conflict and leaves it planned', async () => {
    const plant = given.plant();
    const id = await writeOrder(plant, '6504');
    const client = await clientAt(plant);

    const answer = await client.send(releaseMutation, { input: { id, expectedVersion: 2 } });

    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: `Production order ${id} is at version 1, and the change was made on version 2`,
          path: ['planningReleaseProductionOrder'],
          extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' },
        },
      ],
    });
    expect(await client.send(ordersQuery)).toEqual({
      status: 200,
      data: { planningProductionOrders: [{ id, status: 'planned', version: 1 }] },
    });
  });

  it('denies released jobs to an article reader at the same plant without order access', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const [plant = ''] = plants;
    const [slug = ''] = slugs;
    const id = await writeOrder(plant, '6602');
    const admin = await clientAt(plant);
    expect(await admin.send(releaseMutation, { input: { id, expectedVersion: 1 } })).toMatchObject({
      data: { planningReleaseProductionOrder: { status: 'released' } },
    });
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.article:read'] },
    ]);
    const viewer = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const jobs = `query ($id: ID!) { planningJobOrders(productionOrderId: $id, first: 1) { totalCount } }`;
    expect(await viewer.send(jobs, { id })).toMatchObject({
      data: null,
      errors: [{ extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } }],
    });
  });

  it('E05-S06 a user who reads production orders at the plant but holds no release permission gets FORBIDDEN core.forbidden, and the order stays planned', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const [plant = ''] = plants;
    const [slug = ''] = slugs;
    const id = await writeOrder(plant, '6601');
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read', 'core.article:update'] },
    ]);
    const viewer = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });

    const answer = await viewer.send(releaseMutation, { input: { id, expectedVersion: 1 } });

    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: `You need planning.productionOrder:release at the scope of Production order ${id}`,
          extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' },
        },
      ],
    });
    expect(await viewer.send(ordersQuery)).toEqual({
      status: 200,
      data: { planningProductionOrders: [{ id, status: 'planned', version: 1 }] },
    });
  });
});
