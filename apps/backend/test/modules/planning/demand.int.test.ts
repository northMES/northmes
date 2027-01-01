// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { givenArticle, givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const setDemand = `mutation($input: PlanningSetProductionOrderDemandInput!) {
  planningSetProductionOrderDemand(input:$input) { id version }
}`;
const assign = `mutation($input: PlanningSetDeliveringPlantInput!) {
  planningSetDeliveringPlant(input:$input) { id version deliveringPlantId }
}`;
const createOrder = `mutation($input:PlanningCreateCustomerOrderInput!){planningCreateCustomerOrder(input:$input){id number version}}`;
const updateOrder = `mutation($input:PlanningUpdateCustomerOrderInput!){planningUpdateCustomerOrder(input:$input){id version}}`;
const createLine = `mutation($input:PlanningCreateCustomerOrderLineInput!){planningCreateCustomerOrderLine(input:$input){id version deliveringPlantId stockUnit}}`;
const updateLine = `mutation($input:PlanningUpdateCustomerOrderLineInput!){planningUpdateCustomerOrderLine(input:$input){id version quantity expectedDeliveryDate}}`;
const permissions = [
  'core.customer:read',
  'core.article:read',
  'planning.productionOrder:read',
  'planning.productionOrder:update',
  'planning.customerOrder:read',
  'planning.customerOrder:create',
  'planning.customerOrder:update',
  'planning.customerOrder:assign',
  'planning.customerOrder:supply',
];

describe('E07-S02 customer orders', () => {
  const db = useTestDatabase();
  let host: TestApp;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await host?.app.close();
  });

  async function setup() {
    const {
      company,
      plants: [a = '', b = ''],
      slugs: [slugA = '', slugB = ''],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    const articleId = await givenArticle(db.ownerUrl, {
      code: 'A1',
      name: 'Plate',
      plants: [a, b],
    });
    const customerId = randomUUID(),
      orderId = randomUUID(),
      lineId = randomUUID(),
      po = randomUUID(),
      other = randomUUID();
    const fixture = {
      principal: { type: 'system' as const, id: 'fixture' },
      scopes: [company, a, b],
      reason: 'fixture',
    };
    await db.command(fixture, async (tx) => {
      await tx.query(
        `insert into core.customer(id,scope_id,company_id,code,name) values ($1,$2,$2,'C1','Works')`,
        [customerId, company],
      );
      await tx.query(
        `insert into planning.production_order(id,scope_id,article_id,number,quantity,stock_unit) values ($1,$2,$3,'P1',8,'PIECE'),($4,$5,$3,'P2',8,'PIECE')`,
        [po, a, articleId, other, b],
      );
    });
    const url = await host.app.getUrl();
    const login = async (scopeId: string, keys = permissions) => {
      const { authorization, userId } = await signIn(host.app, db.ownerUrl, [
        { scopeId, permissions: keys },
      ]);
      const at = (slug?: string) =>
        gqlClient(url, {
          headers: { authorization, ...(slug ? { 'x-northmes-plant': slug } : {}) },
        });
      return { at, userId };
    };
    const { at, userId } = await login(company);
    async function seed(scope = company) {
      await db.command(fixture, async (tx) => {
        await tx.query(
          `insert into planning.customer_order(id,scope_id,customer_id,number) values ($1,$2,$3,'CO1')`,
          [orderId, company, customerId],
        );
        await tx.query(
          `insert into planning.customer_order_line(id,scope_id,company_id,customer_order_id,line_number,article_id,quantity,stock_unit,expected_delivery_date) values ($1,$2,$3,$4,1,$5,10,'PIECE','2028-04-04')`,
          [lineId, scope, company, orderId, articleId],
        );
      });
    }
    return {
      company,
      a,
      b,
      slugA,
      slugB,
      articleId,
      customerId,
      orderId,
      lineId,
      po,
      other,
      fixture,
      login,
      seed,
      userId,
      client: at(slugA),
      sibling: at(slugB),
      companyClient: at(),
    };
  }

  it('E07-S02 limits the plant grant to valid allocations even for direct writes', async () => {
    const { fixture, company, a, po, lineId, seed } = await setup();
    await seed();
    const plant = { ...fixture, scopes: [a] };
    const grants = await db.command(
      plant,
      async (tx) =>
        (
          await tx.query(`select
      has_column_privilege('nm_app','planning.customer_order_line','allocated_quantity','UPDATE') as edit,
      has_table_privilege('nm_app','planning.production_order_demand','DELETE') as remove,
      has_function_privilege('nm_app','planning.apply_demand_quantity()','EXECUTE') as invoke`)
        ).rows,
    );
    expect(grants).toEqual([{ edit: false, remove: false, invoke: false }]);
    await expect(
      db.command(plant, (tx) =>
        tx.query(
          `insert into planning.production_order_demand
      (scope_id,company_id,production_order_id,customer_order_line_id,quantity)
      values ($1,$2,$3,$4,9)`,
          [a, company, po, lineId],
        ),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    expect(
      await db.command(
        fixture,
        async (tx) =>
          (
            await tx.query(
              'select allocated_quantity,version from planning.customer_order_line where id=$1',
              [lineId],
            )
          ).rows,
      ),
    ).toEqual([{ allocated_quantity: '0.000000', version: 1 }]);
  });
  it('E07-S02 protects both ends of active demand from direct edits and releases them on unlink', async () => {
    const { fixture, client, seed, po, lineId, a, b, company } = await setup();
    await seed();
    const different = await givenArticle(db.ownerUrl, {
      code: 'A3',
      name: 'Spacer',
      plants: [a, b],
    });
    const link = {
      id: po,
      customerOrderLineId: lineId,
      expectedVersion: 1,
      expectedLineVersion: 1,
      quantity: '4.000001',
    };
    expect(await client.send(setDemand, { input: link })).toMatchObject({
      data: { planningSetProductionOrderDemand: { version: 2 } },
    });
    const edit = (sql: string, id: string, value: string) =>
      db.command({ ...fixture, scopes: id === lineId ? [company, b] : [company, b, a] }, (tx) =>
        tx.query(sql, [id, value]),
      );
    const edits = [
      ['update planning.customer_order_line set scope_id=$2 where id=$1', lineId, b],
      ['update planning.customer_order_line set stock_unit=$2 where id=$1', lineId, 'METRE'],
      ['update planning.customer_order_line set article_id=$2 where id=$1', lineId, different],
      ['update planning.production_order set quantity=$2 where id=$1', po, '4'],
      ['update planning.production_order set stock_unit=$2 where id=$1', po, 'METRE'],
      ['update planning.production_order set article_id=$2 where id=$1', po, different],
      ['update planning.production_order set scope_id=$2 where id=$1', po, b],
    ] as const;
    for (const [sql, id, value] of edits)
      await expect(edit(sql, id, value)).rejects.toMatchObject({ code: '23514' });
    expect(
      await client.send(setDemand, {
        input: {
          id: po,
          customerOrderLineId: lineId,
          expectedVersion: 2,
          expectedLineVersion: 2,
          unlink: true,
        },
      }),
    ).toMatchObject({ data: { planningSetProductionOrderDemand: { version: 3 } } });
    for (const [sql, id, value] of edits) expect((await edit(sql, id, value)).rowCount).toBe(1);
  });
  it('E07-S02 a company move resolves the destination article, header and buyer in the authorized company', async () => {
    const { seed, a, b, company, companyClient, lineId, articleId, orderId, customerId, sibling } =
      await setup();
    await seed(a);
    const result = await companyClient.send(
      `mutation($input:PlanningSetDeliveringPlantInput!){
      planningSetDeliveringPlant(input:$input){version article{id code} customerOrder{id number customer{id code}}}
    }`,
      { input: { id: lineId, companyId: company, expectedVersion: 1, deliveringPlantId: b } },
    );
    expect(
      await sibling.send(`query($id:ID!){planningCustomerOrderLine(id:$id){version}}`, {
        id: lineId,
      }),
    ).toMatchObject({ data: { planningCustomerOrderLine: { version: 2 } } });
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      planningSetDeliveringPlant: {
        version: 2,
        article: { id: articleId, code: 'A1' },
        customerOrder: { id: orderId, number: 'CO1', customer: { id: customerId, code: 'C1' } },
      },
    });
  });
  it('E07-S02 refuses demand on another plant’s line', async () => {
    const { client, po, lineId, seed, b } = await setup();
    await seed(b);
    const result = await client.send(setDemand, {
      input: {
        id: po,
        expectedVersion: 1,
        customerOrderLineId: lineId,
        expectedLineVersion: 1,
        quantity: '4',
      },
    });
    expect(result.errors?.[0]?.extensions).toMatchObject({ code: 'NOT_FOUND' });
  });
  it('E07-S02 refuses a writer without read access before disclosing a line version', async () => {
    const { company, login, slugA, seed, lineId } = await setup();
    await seed();
    const { at } = await login(company, ['planning.customerOrder:assign']);
    expect(
      await at(slugA).send(assign, { input: { id: lineId, expectedVersion: 9, clear: true } }),
    ).toMatchObject({ errors: [{ extensions: { errorCode: 'core.forbidden' } }] });
  });
  it('E07-S02 refuses hidden supply, incompatible articles, bad amounts and missing supply access', async () => {
    const { client, sibling, login, slugA, a, b, seed, po, lineId, fixture } = await setup();
    await seed();
    const input = {
      id: po,
      expectedVersion: 1,
      customerOrderLineId: lineId,
      expectedLineVersion: 1,
      quantity: '4',
    };
    const reader = (
      await login(
        a,
        permissions.filter((p) => p !== 'planning.customerOrder:supply'),
      )
    ).at(slugA);
    expect(await reader.send(setDemand, { input })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.forbidden' } }],
    });
    for (const quantity of ['0', '-1', '1.0000001', '1e2']) {
      expect(await client.send(setDemand, { input: { ...input, quantity } })).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    const different = await givenArticle(db.ownerUrl, { code: 'A2', name: 'Bracket', plants: [a] });
    const id = randomUUID();
    await db.command(fixture, (tx) =>
      tx.query(
        `insert into planning.production_order(id,scope_id,article_id,number,quantity,stock_unit) values ($1,$2,$3,'P3',5,'PIECE')`,
        [id, a, different],
      ),
    );
    expect(await client.send(setDemand, { input: { ...input, id } })).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }],
    });
    expect(await client.send(setDemand, { input })).toMatchObject({
      data: { planningSetProductionOrderDemand: { version: 2 } },
    });
    expect(
      await sibling.send(assign, {
        input: { id: lineId, expectedVersion: 2, deliveringPlantId: b },
      }),
    ).toMatchObject({ errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }] });
    expect(
      await client.send(assign, {
        input: { id: lineId, expectedVersion: 2, deliveringPlantId: a },
      }),
    ).toMatchObject({ data: { planningSetDeliveringPlant: { version: 3 } } });
    const read = `query($id:ID!){planningCustomerOrderLine(id:$id){version}}`;
    expect(await sibling.send(read, { id: lineId })).toMatchObject({
      data: { planningCustomerOrderLine: null },
    });
    expect(
      await client.send(assign, { input: { id: lineId, expectedVersion: 3, clear: true } }),
    ).toMatchObject({
      data: { planningSetDeliveringPlant: { version: 4, deliveringPlantId: null } },
    });
    expect(await sibling.send(read, { id: lineId })).toMatchObject({
      data: { planningCustomerOrderLine: { version: 4 } },
    });
  });
  it.each([
    ['planningCustomerOrder(id:"bad"){id}', 'planning.invalid_customer_order_id', 'id'],
    [
      'planningCustomerOrders(customerId:"bad"){totalCount}',
      'planning.invalid_customer_id',
      'customerId',
    ],
    ['planningCustomerOrderLine(id:"bad"){id}', 'planning.invalid_customer_order_line_id', 'id'],
    [
      'planningCustomerOrderLines(articleId:"bad"){totalCount}',
      'planning.invalid_customer_order_filters',
      'articleId',
    ],
    [
      'planningProductionOrderDemands(customerOrderLineId:"bad"){totalCount}',
      'planning.invalid_demand_filters',
      'customerOrderLineId',
    ],
  ] as const)('E07-S02 identifies the invalid argument in %s', async (query, errorCode, field) => {
    const { client } = await setup();
    const result = await client.send(`query { ${query} }`);
    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'BAD_USER_INPUT',
      errorCode,
      fieldErrors: [{ path: [field], code: errorCode }],
    });
  });
  it('E07-S02 reports order and line conflicts without blaming a specific field', async () => {
    const { client, seed, orderId, customerId, articleId } = await setup();
    await seed();
    const order = await client.send(createOrder, {
      input: { id: orderId, number: 'CO2', customerId },
    });
    const line = await client.send(createLine, {
      input: {
        id: randomUUID(),
        customerOrderId: orderId,
        articleId,
        lineNumber: 1,
        quantity: '1',
        expectedDeliveryDate: '2028-04-04',
      },
    });
    for (const [result, errorCode] of [
      [order, 'planning.customer_order_conflict'],
      [line, 'planning.customer_order_line_conflict'],
    ] as const) {
      const extensions = result.errors?.[0]?.extensions;
      expect(extensions).toMatchObject({ code: 'CONFLICT', errorCode });
      expect(extensions).not.toHaveProperty('fieldErrors');
    }
  });
  it('E07-S02 rejects foreign buyers, headers, articles and destination plants', async () => {
    const { client, companyClient, company, seed, orderId, lineId, articleId } = await setup();
    const foreign = await setup();
    await seed();
    await foreign.seed();
    expect(
      await client.send(createOrder, {
        input: { id: randomUUID(), number: 'C-400', customerId: foreign.customerId },
      }),
    ).toMatchObject({ errors: [{ extensions: { code: 'NOT_FOUND' } }] });
    const input = {
      id: randomUUID(),
      lineNumber: 2,
      quantity: '1',
      expectedDeliveryDate: '2028-04-04',
      customerOrderId: orderId,
      articleId,
    };
    for (const change of [{ customerOrderId: foreign.orderId }, { articleId: foreign.articleId }]) {
      expect(await client.send(createLine, { input: { ...input, ...change } })).toMatchObject({
        errors: [{ extensions: { code: 'NOT_FOUND' } }],
      });
    }
    expect(
      await companyClient.send(assign, {
        input: { id: lineId, companyId: company, expectedVersion: 1, deliveringPlantId: foreign.a },
      }),
    ).toMatchObject({
      errors: [
        {
          extensions: {
            code: 'BAD_USER_INPUT',
            errorCode: 'planning.invalid_delivering_plant',
            fieldErrors: [
              { path: ['deliveringPlantId'], code: 'planning.invalid_delivering_plant' },
            ],
          },
        },
      ],
    });
    expect(
      await client.send(`query($id:ID!){planningCustomerOrder(id:$id){id}}`, {
        id: foreign.orderId,
      }),
    ).toMatchObject({ data: { planningCustomerOrder: null } });
  });
  it('E07-S02 a company writer creates once and edits a header that both plants read', async () => {
    const { client, sibling, login, a, slugA, customerId, orderId } = await setup();
    const input = { id: orderId, number: 'C-201', customerId, customerOwnNumber: 'Buyer 1' };
    expect(await (await login(a)).at(slugA).send(createOrder, { input })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.forbidden' } }],
    });
    for (let i = 0; i < 2; i++)
      expect(await client.send(createOrder, { input })).toMatchObject({
        data: { planningCreateCustomerOrder: { id: orderId, number: 'C-201', version: 1 } },
      });
    expect(
      await client.send(createOrder, { input: { ...input, id: randomUUID(), number: 'c-201' } }),
    ).toMatchObject({
      errors: [
        {
          extensions: {
            code: 'CONFLICT',
            errorCode: 'planning.customer_order_number_taken',
            fieldErrors: [{ path: ['number'], code: 'planning.customer_order_number_taken' }],
          },
        },
      ],
    });
    const change = { input: { ...input, expectedVersion: 1, customerOwnNumber: 'Buyer 2' } };
    expect(await client.send(updateOrder, change)).toMatchObject({
      data: { planningUpdateCustomerOrder: { version: 2 } },
    });
    expect(await sibling.send(updateOrder, change)).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.version_conflict' } }],
    });
    expect(
      await sibling.send(
        `query($id:ID!){planningCustomerOrder(id:$id){customerOwnNumber customer {code name}} planningCustomerOrders(search:"201"){totalCount edges{node{id version}}}}`,
        { id: orderId },
      ),
    ).toMatchObject({
      data: {
        planningCustomerOrder: {
          customerOwnNumber: 'Buyer 2',
          customer: { code: 'C1', name: 'Works' },
        },
        planningCustomerOrders: { totalCount: 1, edges: [{ node: { id: orderId, version: 2 } }] },
      },
    });
  });
  it('E07-S02 reads the current customer order on each line created in one plant request', async () => {
    const { client, seed, orderId, customerId, articleId } = await setup();
    await seed();
    const line = {
      customerOrderId: orderId,
      articleId,
      quantity: '4',
      expectedDeliveryDate: '2028-04-04',
    };
    const result = await client.send(
      `mutation($first: PlanningCreateCustomerOrderLineInput!,
                $change: PlanningUpdateCustomerOrderInput!,
                $second: PlanningCreateCustomerOrderLineInput!) {
        first: planningCreateCustomerOrderLine(input: $first) { customerOrder { id number version } }
        change: planningUpdateCustomerOrder(input: $change) { id number version }
        second: planningCreateCustomerOrderLine(input: $second) { customerOrder { id number version } }
      }`,
      {
        first: { ...line, id: randomUUID(), lineNumber: 2 },
        change: { id: orderId, customerId, number: 'CO2', expectedVersion: 1 },
        second: { ...line, id: randomUUID(), lineNumber: 3 },
      },
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      first: { customerOrder: { id: orderId, number: 'CO1', version: 1 } },
      change: { id: orderId, number: 'CO2', version: 2 },
      second: { customerOrder: { id: orderId, number: 'CO2', version: 2 } },
    });
  });
  it('E07-S02 refuses delivering plant changes without company permission', async () => {
    const { login, a, slugA, seed, lineId } = await setup();
    await seed(a);
    const result = await (await login(a))
      .at(slugA)
      .send(assign, { input: { id: lineId, expectedVersion: 1, clear: true } });
    expect(result.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
  });
  it('E07-S02 creates company lines, assigns one to a plant and reads only visible lines after editing', async () => {
    const { client, sibling, a, articleId, orderId, customerId, lineId, po, login, slugA } =
      await setup();
    expect(
      await client.send(createOrder, { input: { id: orderId, customerId, number: 'C-501' } }),
    ).toMatchObject({ data: { planningCreateCustomerOrder: { version: 1 } } });
    const fields = { articleId, quantity: '4.75', expectedDeliveryDate: '2028-02-29' };
    const input = { id: lineId, customerOrderId: orderId, lineNumber: 10, ...fields };
    for (let i = 0; i < 2; i++)
      expect(await client.send(createLine, { input })).toMatchObject({
        data: {
          planningCreateCustomerOrderLine: {
            version: 1,
            deliveringPlantId: null,
            stockUnit: 'PIECE',
          },
        },
      });
    const line2 = randomUUID();
    expect(
      await client.send(createLine, { input: { ...input, id: line2, lineNumber: 20 } }),
    ).toMatchObject({ data: { planningCreateCustomerOrderLine: { version: 1 } } });
    expect(
      await client.send(assign, {
        input: { id: lineId, expectedVersion: 1, deliveringPlantId: a },
      }),
    ).toMatchObject({ data: { planningSetDeliveringPlant: { version: 2, deliveringPlantId: a } } });
    expect(
      await client.send(updateLine, {
        input: {
          id: lineId,
          expectedVersion: 2,
          ...fields,
          quantity: '5',
          expectedDeliveryDate: '2028-03-01',
        },
      }),
    ).toMatchObject({
      data: {
        planningUpdateCustomerOrderLine: {
          version: 3,
          quantity: '5.000000',
          expectedDeliveryDate: '2028-03-01',
        },
      },
    });
    const list = `query($id:ID!){planningCustomerOrderLines(customerOrderId:$id,search:"501"){totalCount edges{node{id lineNumber article{code} customerOrder{number}}}}}`;
    expect(await sibling.send(list, { id: orderId })).toMatchObject({
      data: {
        planningCustomerOrderLines: {
          totalCount: 1,
          edges: [
            {
              node: {
                id: line2,
                lineNumber: 20,
                article: { code: 'A1' },
                customerOrder: { number: 'C-501' },
              },
            },
          ],
        },
      },
    });
    for (const [customerOrderLineId, expectedVersion, expectedLineVersion, quantity] of [
      [lineId, 1, 3, '5'],
      [line2, 2, 1, '3'],
    ] as const) {
      expect(
        await client.send(setDemand, {
          input: { id: po, expectedVersion, expectedLineVersion, customerOrderLineId, quantity },
        }),
      ).toMatchObject({
        data: { planningSetProductionOrderDemand: { version: expectedVersion + 1 } },
      });
    }
    expect(
      await client.send(setDemand, {
        input: {
          id: po,
          expectedVersion: 3,
          expectedLineVersion: 2,
          customerOrderLineId: line2,
          quantity: '3.000001',
        },
      }),
    ).toMatchObject({ errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }] });
    expect(
      await client.send(updateLine, { input: { id: lineId, expectedVersion: 4, ...fields } }),
    ).toMatchObject({ errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }] });
    const query = `query($id:ID!){planningProductionOrderDemands(productionOrderId:$id){totalCount edges{node{lineNumber quantity customer{code name}}}}}`;
    const reader = await login(a, ['planning.productionOrder:read', 'planning.customerOrder:read']);
    const restricted = await reader.at(slugA).send(query, { id: po });
    expect(restricted.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
    expect(restricted.data).toMatchObject({
      planningProductionOrderDemands: {
        edges: [{ node: { customer: null } }, { node: { customer: null } }],
      },
    });
    expect(await client.send(query, { id: po })).toMatchObject({
      data: {
        planningProductionOrderDemands: {
          totalCount: 2,
          edges: [
            {
              node: {
                lineNumber: 10,
                quantity: '5.000000',
                customer: { code: 'C1', name: 'Works' },
              },
            },
            { node: { lineNumber: 20, quantity: '3.000000' } },
          ],
        },
      },
    });
  });
  it('E07-S02 links, replaces and retires a plant allocation before moving the line to a different plant', async () => {
    const { company, client, companyClient, a, b, seed, po, lineId, fixture, userId } =
      await setup();
    await seed(a);
    const change = (version: number, quantity?: string) =>
      client.send(setDemand, {
        input: {
          id: po,
          expectedVersion: version,
          customerOrderLineId: lineId,
          expectedLineVersion: version,
          ...(quantity ? { quantity } : { unlink: true }),
        },
      });
    expect(await change(1, '8.000001')).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }],
    });
    expect(await change(1, '8')).toMatchObject({
      data: { planningSetProductionOrderDemand: { id: po, version: 2 } },
    });
    expect(await change(2, '3.5')).toMatchObject({
      data: { planningSetProductionOrderDemand: { version: 3 } },
    });
    const move = (expectedVersion: number) =>
      companyClient.send(assign, {
        input: { id: lineId, expectedVersion, companyId: company, deliveringPlantId: b },
      });
    expect(await move(3)).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }],
    });
    expect(await change(3)).toMatchObject({
      data: { planningSetProductionOrderDemand: { version: 4 } },
    });
    expect(await move(4)).toMatchObject({
      data: { planningSetDeliveringPlant: { id: lineId, version: 5, deliveringPlantId: b } },
    });
    const events = await db.command(
      fixture,
      async (tx) =>
        (
          await tx.query(
            `select scope_id,entity_version,data,context from core.event where event='planning.production_order_demand.changed' and scope_id=$1 order by entity_version`,
            [a],
          )
        ).rows,
    );
    expect(events).toMatchObject(
      ['8.000000', '3.500000', null].map((quantity, i) => ({
        scope_id: a,
        entity_version: String(i + 1),
        data: { quantity, customerOrderLineId: lineId, productionOrderId: po },
        context: {
          actor: userId,
          command: 'planning.setProductionOrderDemand',
          correlation_id: expect.any(String),
        },
      })),
    );
  });
  it('E07-S02 serializes competing plant planners on a company line without exposing sibling links', async () => {
    const { seed, lineId, po, other, a, b, slugA, slugB, login, client, sibling } = await setup();
    await seed();
    const planners = [(await login(a)).at(slugA), (await login(b)).at(slugB)] as const;
    const allocate = (index: 0 | 1, expectedLineVersion: number, quantity: string) =>
      planners[index].send(setDemand, {
        input: {
          id: index === 0 ? po : other,
          expectedVersion: 1,
          customerOrderLineId: lineId,
          expectedLineVersion,
          quantity,
        },
      });
    const results = await Promise.all([allocate(0, 1, '6'), allocate(1, 1, '6')]);
    expect(results.filter((result) => result.data)).toHaveLength(1);
    const loser = results[0].errors ? 0 : 1;
    expect(results[loser].errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.version_conflict',
    });
    expect(await allocate(loser, 2, '4.000001')).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.incompatible_demand' } }],
    });
    expect(await allocate(loser, 2, '4')).toMatchObject({
      data: { planningSetProductionOrderDemand: { version: 2 } },
    });
    for (const [at, id] of [
      [client, po],
      [sibling, other],
    ] as const) {
      expect(
        await at.send(
          `query($id:ID!){
        planningCustomerOrderLine(id:$id){allocatedQuantity version}
        planningProductionOrderDemands(customerOrderLineId:$id){totalCount edges{node{productionOrderId productionOrderNumber customerOrderNumber lineNumber}}}
      }`,
          { id: lineId },
        ),
      ).toMatchObject({
        data: {
          planningCustomerOrderLine: { allocatedQuantity: '10.000000', version: 3 },
          planningProductionOrderDemands: {
            totalCount: 1,
            edges: [
              {
                node: {
                  productionOrderId: id,
                  productionOrderNumber: id === po ? 'P1' : 'P2',
                  customerOrderNumber: 'CO1',
                  lineNumber: 1,
                },
              },
            ],
          },
        },
      });
    }
  });
});
