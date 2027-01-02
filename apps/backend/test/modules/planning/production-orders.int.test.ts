// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  givenAssignment,
  givenCompany,
  hostFactory,
  queryAsCore,
  signIn,
  signInAt,
  statementsDuring,
} from '@northmes/backend/testing';
import {
  type CommandContext,
  createTestApp,
  given,
  gqlClient,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** The context of a fixture write at `plant`. */
function fixtureAt(plant: string): CommandContext {
  return { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'fixture' };
}

const ordersQuery = `{
  planningProductionOrders { number quantity status article { code name } }
}`;

/** A statement that reads or writes core.article, as Kysely or plain SQL names it. */
const onArticleTable = /\bcore"?\."?article\b/;

interface OrdersAnswer {
  planningProductionOrders: {
    number: string;
    quantity: string;
    status: string;
    article: { code: string; name: string } | null;
  }[];
}

describe('planningProductionOrders', () => {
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

  /** Writes an article assigned to `plant` and returns its id. */
  function writeArticle(plant: string, code: string, name: string): Promise<string> {
    return givenArticle(db.ownerUrl, { code, name, plants: [plant] });
  }

  /** Writes a planned production order at `plant` for `quantity` of the article `articleId`. */
  async function writeOrder(
    plant: string,
    number: string,
    articleId: string,
    quantity: string,
  ): Promise<string> {
    const id = randomUUID();
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order (scope_id, number, article_id, quantity, id)
         values ($1, $2, $3, $4, $5)`,
        [plant, number, articleId, quantity, id],
      ),
    );
    return id;
  }

  it('requires all three stock order grants and allows the default planner but not the viewer', async () => {
    if (!testApp) throw new Error('Missing host');
    const { app } = testApp;
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const articleId = await writeArticle(plant, 'STK-43', 'Plate');
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
      select scope_id,id,10,'Assembly',1,'MINUTE' from route`,
      [plant, articleId],
    );
    const grants = [
      'planning.productionOrder:create',
      'planning.productionOrder:read',
      'core.article:read',
    ];
    const send = async (permissions: string[], roleKey?: string) => {
      const { authorization, userId } = await signIn(
        app,
        db.ownerUrl,
        roleKey ? [] : [{ scopeId: plant, permissions }],
      );
      if (roleKey) {
        const [role] = await queryAsCore<{ id: string }>(
          db.ownerUrl,
          'select id from core.role where company_id=$1 and key=$2',
          [company, roleKey],
        );
        if (!role) throw new Error('Missing role');
        await givenAssignment(db.ownerUrl, { userId, roleId: role.id, scopeId: plant });
      }
      const client = gqlClient(await app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': slug },
      });
      return client.send(
        `mutation ($input:PlanningCreateProductionOrderInput!){
        planningCreateProductionOrder(input:$input){status}
      }`,
        { input: { id: randomUUID(), articleId, quantity: '1', deadlineDate: '2028-02-29' } },
      );
    };
    const denied = { errors: [{ extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } }] };
    for (const missing of grants)
      expect(await send(grants.filter((grant) => grant !== missing))).toMatchObject(denied);
    expect(await send([], 'planning-viewer')).toMatchObject(denied);
    const state = await db.command(fixtureAt(plant), (tx) =>
      tx.query(`select (select revision from planning.plant_plan_state) as revision,
      (select count(*) from planning.production_order) as orders`),
    );
    expect(state.rows).toEqual([{ revision: null, orders: '0' }]);
    expect(await send([], 'planning-planner')).toMatchObject({
      data: { planningCreateProductionOrder: { status: 'planned' } },
    });
  });

  it('ADR0023 does not guess the original unit for an older stock order', async () => {
    const plant = given.plant();
    const articleId = await writeArticle(plant, 'UNIT-OLD', 'Plate');
    const client = await clientAt(plant);
    const id = randomUUID();
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
      select scope_id,id,10,'Assembly',1,'MINUTE' from route`,
      [plant, articleId],
    );
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order (id,scope_id,number,article_id,quantity,creation_deadline_date)
       values ($1,$2,'OLD',$3,4,'2028-02-29')`,
        [id, plant, articleId],
      ),
    );
    expect(
      await client.send('{planningProductionOrders{stockUnit status priority}}'),
    ).toMatchObject({
      data: { planningProductionOrders: [{ stockUnit: null, status: 'planned', priority: null }] },
    });
    expect(
      await client.send(
        `mutation($input:PlanningReleaseProductionOrderInput!){
      planningReleaseProductionOrder(input:$input){status}
    }`,
        { input: { id, expectedVersion: 1 } },
      ),
    ).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.production_order.stock_unit_unknown' } }],
    });
    const verify = (verifiedStockUnit: string) =>
      client.send(
        `mutation($input:PlanningReleaseProductionOrderInput!){
        planningReleaseProductionOrder(input:$input){status version stockUnit}
      }`,
        { input: { id, expectedVersion: 1, verifiedStockUnit } },
      );
    expect(await verify('METRE')).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.production_order.stock_unit_changed' } }],
    });
    expect(await verify('PIECE')).toMatchObject({
      data: {
        planningReleaseProductionOrder: { status: 'released', version: 2, stockUnit: 'PIECE' },
      },
    });
    const verified = await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `select stock_unit_verified_by is not null and stock_unit_verified_at is not null as recorded
        from planning.production_order where id=$1`,
        [id],
      ),
    );
    expect(verified.rows).toEqual([{ recorded: true }]);
  });

  it('ADR0023 refuses to release an existing stock quantity in a different unit', async () => {
    const plant = given.plant();
    const articleId = await writeArticle(plant, 'UNIT-42', 'Plate');
    const client = await clientAt(plant);
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
      select scope_id,id,10,'Assembly',1,'MINUTE' from route`,
      [plant, articleId],
    );
    const input = { id: randomUUID(), articleId, quantity: '4', deadlineDate: '2028-02-29' };
    const create = () =>
      client.send(
        `mutation ($input:PlanningCreateProductionOrderInput!){
      planningCreateProductionOrder(input:$input){id stockUnit}
    }`,
        { input },
      );
    const original = {
      data: { planningCreateProductionOrder: { id: input.id, stockUnit: 'PIECE' } },
    };
    expect(await create()).toMatchObject(original);
    const unit = async (stockUnit: string, expectedVersion: number) =>
      expect(
        await client.send(
          `mutation ($input:CoreUpdateArticleInput!){coreUpdateArticle(input:$input){stockUnit}}`,
          { input: { id: articleId, code: 'UNIT-42', name: 'Plate', stockUnit, expectedVersion } },
        ),
      ).toMatchObject({ data: { coreUpdateArticle: { stockUnit } } });
    await unit('METRE', 1);
    expect(await create()).toMatchObject(original);
    const release = () =>
      client.send(
        `mutation($input:PlanningReleaseProductionOrderInput!){
      planningReleaseProductionOrder(input:$input){status}
    }`,
        { input: { id: input.id, expectedVersion: 1 } },
      );
    expect(await release()).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.production_order.stock_unit_changed' } }],
    });
    const state = await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `select status,version,(select revision from planning.plant_plan_state) as revision,
       (select count(*) from planning.job_order) as jobs from planning.production_order`,
      ),
    );
    expect(state.rows).toEqual([{ status: 'planned', version: 1, revision: '1', jobs: '0' }]);
    await unit('PIECE', 2);
    expect(await release()).toMatchObject({
      data: { planningReleaseProductionOrder: { status: 'released' } },
    });
  });

  it('creates a stock order once after routing setup and releases it without machine setup', async () => {
    const plant = given.plant();
    const articleId = await writeArticle(plant, 'STK-42', 'Plate');
    const client = await clientAt(plant);
    const create = `mutation ($input:PlanningCreateProductionOrderInput!) {
      planningCreateProductionOrder(input:$input){id number quantity priority deadlineDate deadlineTime version routingSnapshotStatus}
    }`;
    const input = {
      id: randomUUID(),
      articleId,
      quantity: '2.500001',
      priority: 9999,
      deadlineDate: '2028-02-29',
    };
    const send = (changes: object = {}) => client.send(create, { input: { ...input, ...changes } });
    expect(await send()).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.production_order.routing_required' } }],
    });
    expect(await client.send('{planningProductionOrders{id}}')).toMatchObject({
      data: { planningProductionOrders: [] },
    });
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit,
      retool_time_entry_value,retool_time_entry_unit,fixed_time_entry_value,fixed_time_entry_unit,lead_time_entry_value,lead_time_entry_unit)
      select scope_id,id,10,'Assembly',1,'MINUTE',2,'MINUTE',3,'SECOND',1,'HOUR' from route`,
      [plant, articleId],
    );
    for (const invalid of [
      { quantity: '0' },
      { quantity: '0.0000001' },
      { priority: 0 },
      { priority: 10000 },
      { deadlineDate: '2026-02-29' },
      { number: 'new' },
    ]) {
      expect(await send(invalid)).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    const other = await clientAt(given.plant());
    expect((await other.send(create, { input })).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.production_order.routing_required',
    });
    const number = `PO-${input.id.slice(-12).toUpperCase()}`;
    const result = {
      data: {
        planningCreateProductionOrder: {
          id: input.id,
          number,
          quantity: input.quantity,
          priority: 9999,
          deadlineDate: input.deadlineDate,
          deadlineTime: null,
          version: 1,
          routingSnapshotStatus: 'pending',
        },
      },
    };
    for (const answer of await Promise.all([send(), send()])) expect(answer).toMatchObject(result);
    expect(await send({ id: randomUUID(), number })).toMatchObject({
      errors: [
        {
          extensions: {
            code: 'CONFLICT',
            errorCode: 'planning.production_order.number_taken',
            fieldErrors: [
              {
                path: ['number'],
                code: 'planning.production_order.number_taken',
                message: 'This order number is in use at the plant.',
              },
            ],
          },
        },
      ],
    });
    for (const change of [
      { quantity: '7' },
      { number: 'PO-OTHER' },
      { priority: null },
      { priority: 1 },
    ]) {
      expect(await send(change)).toMatchObject({
        errors: [
          {
            extensions: {
              code: 'CONFLICT',
              errorCode: 'planning.production_order.id_taken',
              fieldErrors: [
                {
                  path: ['id'],
                  code: 'planning.production_order.id_taken',
                  message: 'This order ID is in use.',
                },
              ],
            },
          },
        ],
      });
    }
    expect(
      await client.send(
        `mutation ($input:PlanningReleaseProductionOrderInput!){
      planningReleaseProductionOrder(input:$input){id version routingSnapshotStatus}
    }`,
        { input: { id: input.id, expectedVersion: 1 } },
      ),
    ).toMatchObject({
      data: {
        planningReleaseProductionOrder: {
          id: input.id,
          version: 2,
          routingSnapshotStatus: 'recorded',
        },
      },
    });
    const { rows } = await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        'select revision,quantity,equipment_id from planning.plant_plan_state cross join planning.job_order',
      ),
    );
    expect(rows).toEqual([{ revision: '2', quantity: input.quantity, equipment_id: null }]);
    if (!testApp) throw new Error('Missing host');
    await writeOrder(plant, 'A-legacy', articleId, '1');
    const batch = `query($ids:[ID!]!){planningGanttJobs(orderIds:$ids){productionOrderId displayNumber sequence equipmentId operation{retoolTimeS fixedTimeS leadTimeS}}}`;
    for (const query of [
      `query($n:Int!){planningGanttJobs(orderIds:["${input.id}"],first:$n){id}}`,
      `query($n:Int!){planningGanttRows(first:1){edges{node{jobs(first:$n){id}}}}}`,
      `query($n:Int!){planningBoard(first:$n,from:"2030-01-01T00:00:00Z",to:"2030-01-02T00:00:00Z"){id}}`,
    ]) {
      for (const n of [0, 5001]) {
        expect((await client.send(query, { n })).errors?.[0]?.extensions).toMatchObject({
          code: 'BAD_USER_INPUT',
        });
      }
    }
    expect(await other.send(batch, { ids: [input.id] })).toMatchObject({
      data: { planningGanttJobs: [] },
    });
    expect(await client.send(batch, { ids: [input.id.toUpperCase()] })).toMatchObject({
      data: { planningGanttJobs: [{ productionOrderId: input.id }] },
    });
    expect(
      await client.send(batch, { ids: [input.id, input.id.toUpperCase(), randomUUID()] }),
    ).toMatchObject({
      data: {
        planningGanttJobs: [
          {
            productionOrderId: input.id,
            displayNumber: `${number}.10`,
            sequence: 10,
            equipmentId: null,
            operation: { retoolTimeS: 120, fixedTimeS: 3, leadTimeS: 3600 },
          },
        ],
      },
    });
    for (const ids of [[], ['invalid'], Array.from({ length: 101 }, () => randomUUID())]) {
      expect((await client.send(batch, { ids })).errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
      });
    }
    const gantt = `{
      planningGanttRows(first: 2) {
        totalCount pageInfo { hasNextPage }
        edges { node {
          order { number priority deadlineDate article { code } }
          span { setupStartAt endAt }
          firstSetupStartAt lastEndAt
          jobs { displayNumber sequence equipmentId }
        } }
      }
    }`;
    const { result: page, statements } = await statementsDuring(testApp.app, () =>
      client.send(gantt),
    );
    expect(page).toMatchObject({
      data: {
        planningGanttRows: {
          totalCount: 2,
          pageInfo: { hasNextPage: false },
          edges: [
            {
              node: {
                order: { number: 'A-legacy', deadlineDate: null, article: { code: 'STK-42' } },
                span: null,
                firstSetupStartAt: null,
                lastEndAt: null,
                jobs: [],
              },
            },
            {
              node: {
                order: {
                  number,
                  priority: 9999,
                  deadlineDate: input.deadlineDate,
                  article: { code: 'STK-42' },
                },
                span: null,
                jobs: [{ displayNumber: `${number}.10`, sequence: 10, equipmentId: null }],
              },
            },
          ],
        },
      },
    });
    expect(statements.filter((statement) => onArticleTable.test(statement))).toHaveLength(1);
    expect(statements.filter((statement) => statement.includes('job_order_detail'))).toHaveLength(
      2,
    );
    expect(
      await client.send(
        `mutation ($input:PlanningSetProductionOrderDeadlineInput!){
      planningSetProductionOrderDeadline(input:$input){version}
    }`,
        {
          input: {
            id: input.id,
            expectedVersion: 2,
            deadlineDate: '2028-03-01',
            deadlineTime: '00:00',
          },
        },
      ),
    ).toMatchObject({
      data: { planningSetProductionOrderDeadline: { version: 3 } },
    });
    expect(await send()).toMatchObject({
      data: {
        planningCreateProductionOrder: {
          id: input.id,
          version: 3,
          deadlineDate: '2028-03-01',
          deadlineTime: '00:00',
        },
      },
    });
    expect(await send({ deadlineDate: '2028-03-01', deadlineTime: '00:00' })).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT' } }],
    });
    expect(
      await client.send(
        `mutation ($input:PlanningSetProductionOrderPriorityInput!){
        planningSetProductionOrderPriority(input:$input){version priority status}
      }`,
        { input: { id: input.id, expectedVersion: 3, priority: null } },
      ),
    ).toMatchObject({
      data: {
        planningSetProductionOrderPriority: { version: 4, priority: null, status: 'released' },
      },
    });
    expect(await send()).toMatchObject({
      data: { planningCreateProductionOrder: { version: 4, priority: null } },
    });
    expect(await send({ priority: null })).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT' } }],
    });
    const revision = await db.command(fixtureAt(plant), (tx) =>
      tx.query('select revision from planning.plant_plan_state'),
    );
    expect(revision.rows).toEqual([{ revision: '4' }]);
    const revisions = await db.command(fixtureAt(plant), (tx) =>
      tx.query(`select entity_version, data from core.event
        where event = 'planning.plan.revised' and entity_id = scope_id order by entity_version`),
    );
    expect(revisions.rows).toEqual(
      ['1', '2', '3', '4'].map((version) => ({
        entity_version: version,
        data: { changedJobOrderIds: null },
      })),
    );
    expect(
      await client.send(`{
      planningBoard(from:"2028-02-01T00:00:00Z",to:"2028-03-01T00:00:00Z"){id}
    }`),
    ).toMatchObject({ data: { planningBoard: [] } });
    const unplaced = `{
      planningUnplacedJobOrders(first: 10) {
        totalCount
        edges { node { displayNumber cycleTime productionOrder { number deadlineDate article { code } } } }
      }
    }`;
    expect(await other.send(unplaced)).toMatchObject({
      data: { planningUnplacedJobOrders: { totalCount: 0, edges: [] } },
    });
    expect(await client.send(unplaced)).toMatchObject({
      data: {
        planningUnplacedJobOrders: {
          totalCount: 1,
          edges: [
            {
              node: {
                displayNumber: `${number}.10`,
                cycleTime: 60,
                productionOrder: {
                  number,
                  deadlineDate: '2028-03-01',
                  article: { code: 'STK-42' },
                },
              },
            },
          ],
        },
      },
    });
  });

  it('E07-S01 pages equal deadlines by priority before number in both directions', async () => {
    const plant = given.plant();
    const client = await clientAt(plant);
    const article = await writeArticle(plant, 'PAGE', 'Plate');
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order (scope_id, number, article_id, quantity, deadline_date, priority)
         select $1, 'P' || (100 + i), $2, 1, '2030-01-07', case i when 40 then 1 when 39 then 10 end
         from generate_series(1,40) i`,
        [plant, article],
      ),
    );
    const sort = 'orderBy:[{field:DEADLINE},{field:PRIORITY},{field:NUMBER}]';
    const page = async (args: string) => {
      const result = await client.send<{
        planningGanttRows: { edges: { cursor: string; node: { order: { number: string } } }[] };
      }>(`{planningGanttRows(${args}){edges{cursor node{order{number}}}}}`);
      expect(result.errors).toBeUndefined();
      const edges = result.data?.planningGanttRows.edges ?? [];
      return {
        numbers: edges.map((e) => e.node.order.number),
        start: edges[0]?.cursor,
        end: edges.at(-1)?.cursor,
      };
    };
    expect((await page('first:1')).numbers).toEqual(['P101']);
    const first = await page(`${sort},first:20`);
    const second = await page(`${sort},first:20,after:"${first.end}"`);
    expect([...first.numbers, ...second.numbers]).toEqual([
      'P140',
      'P139',
      ...Array.from({ length: 38 }, (_, i) => `P${101 + i}`),
    ]);
    expect((await page(`${sort},last:20,before:"${second.start}"`)).numbers).toEqual(first.numbers);
    expect((await page(`${sort},first:2,search:"p13"`)).numbers).toEqual(['P139', 'P130']);
  });

  it('E07-S01 seeks through unresolved deadlines and blank priorities in either sort direction', async () => {
    const plant = given.plant();
    const client = await clientAt(plant);
    const article = await writeArticle(plant, 'SEEK', 'Plate');
    await db.command(fixtureAt(plant), async (tx) => {
      await tx.query(
        `update core.plant set time_zone='Europe/Stockholm',production_day_start='06:00' where id=$1`,
        [plant],
      );
      await tx.query(
        `insert into core.settings_change(scope_id,module_id,version,overrides,actor_id,reason)
         values ($1,'planning',1,'{"deadlineRule":"endOfShift"}',uuidv7(),'fixture')`,
        [plant],
      );
      // No plant shifts. A date without an explicit time is unresolved.
      await tx.query(
        `insert into planning.production_order
           (scope_id, number, article_id, quantity, deadline_date, deadline_time, priority)
         values ($1,'Early',$2,1,'2030-01-07','00:00',null),
                ($1,'Late',$2,1,'2030-01-07','12:00',null),
                ($1,'Closed',$2,1,'2030-01-07',null,1),
                ($1,'Undated',$2,1,null,null,9999),
                ($1,'Blank',$2,1,'2030-01-07',null,null)`,
        [plant, article],
      );
    });
    for (const direction of ['ASC', 'DESC']) {
      const sort = `orderBy:[{field:DEADLINE,direction:${direction}},
        {field:PRIORITY,direction:${direction}},{field:NUMBER}]`;
      const page = async (args: string) => {
        const result = await client.send<{
          planningGanttRows: { edges: { cursor: string; node: { order: { number: string } } }[] };
        }>(`{planningGanttRows(${sort},${args}){edges{cursor node{order{number}}}}}`);
        expect(result.errors).toBeUndefined();
        return result.data?.planningGanttRows.edges ?? [];
      };
      const first = await page('first:2');
      const middle = await page(`first:2,after:"${first.at(-1)?.cursor}"`);
      const last = await page(`first:2,after:"${middle.at(-1)?.cursor}"`);
      expect([...first, ...middle, ...last].map((e) => e.node.order.number)).toEqual(
        direction === 'ASC'
          ? ['Early', 'Late', 'Closed', 'Undated', 'Blank']
          : ['Late', 'Early', 'Undated', 'Closed', 'Blank'],
      );
      expect(await page(`last:2,before:"${last[0]?.cursor}"`)).toEqual(middle);
      expect(await page(`last:2,before:"${middle[0]?.cursor}"`)).toEqual(first);
    }
  });

  it('#1116 rejects empty, malformed and oversized Gantt order ID lists and accepts 100 IDs', async () => {
    const client = await clientAt(given.plant());
    const query = `query($ids:[ID!]){planningGanttRows(orderIds:$ids){totalCount}}`;
    const ids = Array.from({ length: 100 }, () => randomUUID());
    for (const invalid of [[], [randomUUID(), 'invalid'], [...ids, randomUUID()]]) {
      expect(await client.send(query, { ids: invalid })).toMatchObject({
        data: null,
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    expect(await client.send(query, { ids })).toMatchObject({
      data: { planningGanttRows: { totalCount: 0 } },
    });
  });

  it('#1116 counts and pages only requested Gantt orders at the selected plant', async () => {
    const plant = given.plant();
    const other = given.plant();
    const article = await writeArticle(plant, 'LOCAL', 'Plate');
    await writeOrder(plant, 'A', article, '1');
    const b = await writeOrder(plant, 'B', article, '1');
    const c = await writeOrder(plant, 'C', article, '1');
    const hidden = await writeOrder(other, 'D', await writeArticle(other, 'OTHER', 'Plate'), '1');
    const client = await clientAt(plant);
    const query = `query($ids:[ID!]){
      planningGanttRows(first:1,orderIds:$ids){totalCount edges{node{id}} pageInfo{hasNextPage}}
    }`;
    expect(await client.send(query, { ids: [c, hidden, b, b, randomUUID()] })).toMatchObject({
      data: {
        planningGanttRows: {
          totalCount: 2,
          edges: [{ node: { id: b } }],
          pageInfo: { hasNextPage: true },
        },
      },
    });
    expect(await client.send(query, { ids: null })).toMatchObject({
      data: { planningGanttRows: { totalCount: 3 } },
    });
  });

  it('ADR0089 limits matching orders even when the first Gantt page omits counts and jobs', async () => {
    const plant = given.plant();
    const client = await clientAt(plant);
    const article = await writeArticle(plant, 'LIMIT', 'Order limit');
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order (scope_id, number, article_id, quantity)
         select $1, 'MATCH-' || i, $2, 1 from generate_series(1, 1250) i`,
        [plant, article],
      ),
    );
    const other = await writeOrder(plant, 'OTHER', article, '1');
    expect(
      await client.send(`{planningGanttRows(orderIds:["${other}"]){totalCount edges{node{id}}}}`),
    ).toMatchObject({
      data: { planningGanttRows: { totalCount: 1, edges: [{ node: { id: other } }] } },
    });
    const query = `query($search:String,$sort:[GanttRowOrderBy!]) {
      planningGanttRows(first:1,search:$search,orderBy:$sort){pageInfo{hasNextPage}}
    }`;
    for (const sort of [
      undefined,
      [{ field: 'DEADLINE' }, { field: 'PRIORITY' }, { field: 'NUMBER' }],
    ]) {
      expect(await client.send(query, { search: 'MATCH-', sort })).toMatchObject({
        data: { planningGanttRows: { pageInfo: { hasNextPage: true } } },
      });
      expect(await client.send(query, { sort })).toMatchObject({
        errors: [{ extensions: { errorCode: 'planning.gantt.too_many_orders' } }],
      });
    }
    expect(await client.send(`{planningGanttRows(withJobsOnly:true){totalCount}}`)).toMatchObject({
      data: { planningGanttRows: { totalCount: 0 } },
    });
  });

  it('E07-S09 refuses inverted and oversized board chunks before reading jobs', async () => {
    const client = await clientAt(given.plant());
    const chunk = `query($to: DateTime!) {
      planningBoard(from:"2026-01-01T00:00:00Z",to:$to) { id setupStartAt runStartAt endAt }
    }`;
    expect(await client.send(chunk, { to: '2027-01-01T00:00:00Z' })).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.board.range_too_large' } }],
    });
    expect(await client.send(chunk, { to: '2025-12-31T23:59:59Z' })).toMatchObject({
      errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
    });
    expect(await client.send(chunk, { to: '2026-04-01T00:00:00Z' })).toMatchObject({
      data: { planningBoard: [] },
    });
  });

  it('pages unplaced jobs with identical sequence numbers exactly once', async () => {
    const plant = given.plant();
    const article = await writeArticle(plant, 'CURSOR', 'Plate');
    const client = await clientAt(plant);
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
      select scope_id,id,10,'Assembly',1,'MINUTE' from route`,
      [plant, article],
    );
    for (const number of ['A', 'B', 'C']) await writeOrder(plant, number, article, '1');
    const { rows } = await db.command(fixtureAt(plant), (tx) =>
      tx.query<{ id: string }>('select id from planning.production_order'),
    );
    for (const { id } of rows)
      expect(
        await client.send(
          `mutation($input:PlanningReleaseProductionOrderInput!){
      planningReleaseProductionOrder(input:$input){status}
    }`,
          { input: { id, expectedVersion: 1 } },
        ),
      ).toMatchObject({ data: { planningReleaseProductionOrder: { status: 'released' } } });
    const batch = `query($ids:[ID!]!,$n:Int!){planningGanttJobs(orderIds:$ids,first:$n){id}}`;
    await writeOrder(plant, 'BB', article, '1');
    expect(
      await client.send(`{
      board:planningGanttRows(withJobsOnly:true){totalCount}
      gantt:planningGanttRows{totalCount}
    }`),
    ).toMatchObject({ data: { board: { totalCount: 3 }, gantt: { totalCount: 4 } } });
    const ids = rows.map(({ id }) => id);
    expect(await client.send(batch, { ids, n: 2 })).toMatchObject({
      data: null,
      errors: [{ extensions: { errorCode: 'planning.board.range_too_large' } }],
    });
    expect(await client.send(batch, { ids, n: 3 })).toMatchObject({
      data: { planningGanttJobs: [{}, {}, {}] },
    });
    const page = (after?: string) =>
      client.send<{
        planningUnplacedJobOrders: {
          edges: { node: { displayNumber: string } }[];
          pageInfo: { endCursor: string; hasNextPage: boolean };
        };
      }>(
        `query($after:String){
      planningUnplacedJobOrders(first:2,after:$after){edges{node{displayNumber}} pageInfo{endCursor hasNextPage}}
    }`,
        { after },
      );
    const first = (await page()).data?.planningUnplacedJobOrders;
    expect(first?.pageInfo.hasNextPage).toBe(true);
    const last = (await page(first?.pageInfo.endCursor)).data?.planningUnplacedJobOrders;
    expect(last?.pageInfo.hasNextPage).toBe(false);
    expect(
      [...(first?.edges ?? []), ...(last?.edges ?? [])]
        .map(({ node }) => node.displayNumber)
        .sort(),
    ).toEqual(['A.10', 'B.10', 'C.10']);
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity)
        select scope_id,production_order_operation_id,1 from planning.job_order
        cross join generate_series(1,2500) where scope_id=$1`,
        [plant],
      ),
    );
    const aliased = await client.send<{
      a: { edges: { node: { jobs: unknown[] } }[] };
      b: { edges: { node: { jobs: unknown[] } }[] };
    }>(`{
      a: planningGanttRows(first:1){edges{node{jobs(first:2501){id}}}}
      b: planningGanttRows(last:1){edges{node{jobs(first:2501){id}}}}
    }`);
    expect(aliased.errors).toBeUndefined();
    expect(aliased.data?.a.edges[0]?.node.jobs).toHaveLength(2501);
    expect(aliased.data?.b.edges[0]?.node.jobs).toHaveLength(2501);
    expect(
      await client.send('{planningGanttRows(first:1){edges{node{jobs(first:2500){id}}}}}'),
    ).toMatchObject({
      data: null,
      errors: [{ extensions: { errorCode: 'planning.board.range_too_large' } }],
    });
  });

  it('E07-S01 refuses deadline changes, no-ops and stale versions without order read at the plant', async () => {
    if (!testApp) throw new Error('Missing host');
    const {
      plants: [plant, sibling],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!plant || !sibling || !slug) throw new Error('Missing plants');
    const id = await writeOrder(plant, '6311', await writeArticle(plant, 'SH-6311', 'Shelf'), '5');
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:update'] },
      { scopeId: sibling, permissions: ['planning.productionOrder:read'] },
    ]);
    const client = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const mutation = `mutation ($input:PlanningSetProductionOrderDeadlineInput!){
      planningSetProductionOrderDeadline(input:$input){number version deadlineDate deadlineTime}
    }`;
    for (const input of [
      { id, expectedVersion: 1, clear: true },
      { id, expectedVersion: 2, deadlineDate: '2028-02-29' },
      { id, expectedVersion: 1, deadlineDate: '2028-02-29' },
    ]) {
      expect.soft(await client.send(mutation, { input })).toMatchObject({
        data: null,
        errors: [{ extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } }],
      });
    }
    const { rows } = await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `select version, deadline_date, deadline_time,
          (select revision from planning.plant_plan_state) as revision
         from planning.production_order where id = $1`,
        [id],
      ),
    );
    expect(rows).toEqual([
      { version: 1, deadline_date: null, deadline_time: null, revision: null },
    ]);
  });

  it('PO4 refuses priority edits and no-ops without read access and preserves the order and plan', async () => {
    if (!testApp) throw new Error('Missing host');
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const article = await writeArticle(plant, 'P4', 'Plate');
    const id = randomUUID();
    await db.command(fixtureAt(plant), async (tx) => {
      await tx.query(
        `insert into planning.production_order (scope_id, number, article_id, quantity, id, creation_deadline_date, priority)
         values ($1, 'manual', $2, 1, $3, '2028-02-29', 5)`,
        [plant, article, id],
      );
      await tx.query('insert into planning.plant_plan_state (scope_id, revision) values ($1, 7)', [
        plant,
      ]);
    });
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:update'] },
    ]);
    const updater = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const mutation = `mutation ($input:PlanningSetProductionOrderPriorityInput!){
      planningSetProductionOrderPriority(input:$input){number quantity priority version}
    }`;
    for (const priority of [5, 6, null]) {
      expect(
        await updater.send(mutation, { input: { id, expectedVersion: 1, priority } }),
      ).toMatchObject({
        data: null,
        errors: [{ extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } }],
      });
    }
    const client = await clientAt(plant);
    expect(await client.send('{planningProductionOrders{priority version}}')).toMatchObject({
      data: { planningProductionOrders: [{ priority: 5, version: 1 }] },
    });
    const plan = await db.command(fixtureAt(plant), (tx) =>
      tx.query('select revision from planning.plant_plan_state'),
    );
    expect(plan.rows).toEqual([{ revision: '7' }]);
  });

  it('PO4 protects priority edits and revises the plan once per actual change', async () => {
    if (!testApp) throw new Error('Missing host');
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const article = await writeArticle(plant, 'P4', 'Plate');
    const legacy = await writeOrder(plant, 'legacy', article, '1');
    const id = randomUUID();
    await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `insert into planning.production_order (scope_id, number, article_id, quantity, id, creation_deadline_date)
       values ($1, 'manual', $2, 1, $3, '2028-02-29')`,
        [plant, article, id],
      ),
    );
    const mutation = `mutation ($input:PlanningSetProductionOrderPriorityInput!){
      planningSetProductionOrderPriority(input:$input){priority version}
    }`;
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const reader = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const input = { id, expectedVersion: 1, priority: 1 };
    expect(await reader.send(mutation, { input })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.forbidden' } }],
    });
    const client = await clientAt(plant);
    const save = (changes: object) => client.send(mutation, { input: { ...input, ...changes } });
    expect(await save({ id: legacy })).toMatchObject({
      errors: [{ extensions: { errorCode: 'planning.production_order.not_manual' } }],
    });
    for (const priority of [0, 10000]) {
      expect(await save({ priority })).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    for (const priority of [1.5, '1']) {
      expect(await save({ priority })).toMatchObject({
        status: 400,
        errors: [{ message: expect.stringContaining('input.priority') }],
      });
    }
    expect(await save({})).toMatchObject({
      data: { planningSetProductionOrderPriority: { priority: 1, version: 2 } },
    });
    expect(await save({ priority: null })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.version_conflict' } }],
    });
    expect(await save({ expectedVersion: 2 })).toMatchObject({
      data: { planningSetProductionOrderPriority: { version: 2 } },
    });
    const retry = (priority: number | null) =>
      client.send(
        `mutation ($input:PlanningCreateProductionOrderInput!){
          planningCreateProductionOrder(input:$input){priority version}
        }`,
        {
          input: {
            id,
            number: 'manual',
            articleId: article,
            quantity: '1',
            deadlineDate: '2028-02-29',
            priority,
          },
        },
      );
    expect(await retry(null)).toMatchObject({
      data: { planningCreateProductionOrder: { priority: 1, version: 2 } },
    });
    expect(await save({ expectedVersion: 2, priority: null })).toMatchObject({
      data: { planningSetProductionOrderPriority: { priority: null, version: 3 } },
    });
    expect(await retry(1)).toMatchObject({ errors: [{ extensions: { code: 'CONFLICT' } }] });
    const events = await db.command(fixtureAt(plant), (tx) =>
      tx.query(
        `select entity_version,data from core.event where event='planning.plan.revised' order by entity_version`,
      ),
    );
    expect(events.rows).toEqual(
      ['1', '2'].map((entity_version) => ({ entity_version, data: { changedJobOrderIds: null } })),
    );
  });

  it('E07-S01 protects deadline edits and keeps a date-only promise distinct from midnight', async () => {
    if (!testApp) throw new Error('Missing host');
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    await writeOrder(plant, '6310', await writeArticle(plant, 'SH-6310', 'Shelf board'), '5');
    const {
      rows: [order],
    } = await db.command(fixtureAt(plant), (tx) =>
      tx.query<{ id: string }>('select id from planning.production_order'),
    );
    if (!order) throw new Error('Missing order');
    const mutation = `mutation ($input:PlanningSetProductionOrderDeadlineInput!){
      planningSetProductionOrderDeadline(input:$input){version deadlineDate deadlineTime}
    }`;
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const reader = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    const input = { id: order.id, expectedVersion: 1, deadlineDate: '2028-02-29' };
    expect(await reader.send(mutation, { input })).toMatchObject({
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
    const writer = await clientAt(plant);
    const save = (changes: object) => writer.send(mutation, { input: { ...input, ...changes } });
    for (const invalid of [
      { deadlineDate: '2027-02-29' },
      { deadlineTime: '24:00' },
      { deadlineDate: null, deadlineTime: '12:00' },
      { deadlineDate: null },
      { clear: true },
    ]) {
      expect(await save(invalid)).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    expect(await save({})).toMatchObject({
      data: {
        planningSetProductionOrderDeadline: {
          version: 2,
          deadlineDate: input.deadlineDate,
          deadlineTime: null,
        },
      },
    });
    expect(await save({ deadlineTime: '10:15' })).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT', errorCode: 'core.version_conflict' } }],
    });
    expect(await save({ expectedVersion: 2, deadlineTime: '00:00' })).toMatchObject({
      data: {
        planningSetProductionOrderDeadline: {
          version: 3,
          deadlineDate: input.deadlineDate,
          deadlineTime: '00:00',
        },
      },
    });
    expect(await save({ expectedVersion: 3, clear: true, deadlineDate: null })).toMatchObject({
      data: {
        planningSetProductionOrderDeadline: { version: 4, deadlineDate: null, deadlineTime: null },
      },
    });
    expect(await save({ expectedVersion: 4, clear: true, deadlineDate: null })).toMatchObject({
      data: { planningSetProductionOrderDeadline: { version: 4 } },
    });
    const revision = await db.command(fixtureAt(plant), (tx) =>
      tx.query('select revision from planning.plant_plan_state'),
    );
    expect(revision.rows).toEqual([{ revision: '3' }]);
  });

  it('E07-S01 rejects a deadline time without a plant date', async () => {
    const plant = given.plant();
    const article = await writeArticle(plant, 'A', 'Bracket');
    await expect(
      db.command(fixtureAt(plant), (tx) =>
        tx.query(
          `insert into planning.production_order (scope_id, number, article_id, quantity, deadline_time)
           values ($1, '6101', $2, 1, '14:30')`,
          [plant, article],
        ),
      ),
    ).rejects.toMatchObject({ code: '23514', constraint: 'production_order_deadline_check' });
  });

  it('E07-S01 keeps undated orders, date-only deadlines and explicit midnight distinct through release', async () => {
    const plant = given.plant();
    const article = await writeArticle(plant, 'B', 'Bracket');
    await queryAsCore(
      db.ownerUrl,
      `with route as (
      insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1 returning scope_id,id
    ) insert into core.routing_operation(scope_id,routing_id,operation_number,name,cycle_time_entry_value,cycle_time_entry_unit)
      select scope_id,id,10,'Assembly',1,'MINUTE' from route`,
      [plant, article],
    );
    await writeOrder(plant, '6101', article, '1');
    const dated = await db.command(fixtureAt(plant), (tx) =>
      tx.query<{ id: string; number: string }>(
        `insert into planning.production_order
           (scope_id, number, article_id, quantity, deadline_date, deadline_time)
         values ($1, '6102', $2, 1, '2028-02-29', null),
                ($1, '6103', $2, 1, '2028-02-29', '00:00'),
                ($1, '6104', $2, 1, '2028-02-29', '15:45')
         returning id, number`,
        [plant, article],
      ),
    );
    const client = await clientAt(plant);
    const fields = 'number deadlineDate deadlineTime version';
    const midnight = {
      number: '6103',
      deadlineDate: '2028-02-29',
      deadlineTime: '00:00',
      version: 2,
    };
    const released = await client.send(
      `mutation ($input: PlanningReleaseProductionOrderInput!) {
        planningReleaseProductionOrder(input: $input) { ${fields} }
      }`,
      { input: { id: dated.rows.find((row) => row.number === '6103')?.id, expectedVersion: 1 } },
    );
    expect(released).toEqual({ status: 200, data: { planningReleaseProductionOrder: midnight } });
    expect(await client.send(`{ planningProductionOrders { ${fields} } }`)).toEqual({
      status: 200,
      data: {
        planningProductionOrders: [
          { number: '6101', deadlineDate: null, deadlineTime: null, version: 1 },
          { number: '6102', deadlineDate: '2028-02-29', deadlineTime: null, version: 1 },
          midnight,
          { number: '6104', deadlineDate: '2028-02-29', deadlineTime: '15:45', version: 1 },
        ],
      },
    });
  });

  it("E02-S04 planningProductionOrders lists the plant's orders with their article names", async () => {
    const plant = given.plant();
    const shelf = await writeArticle(plant, 'SH-210', 'Shelf board');
    const leg = await writeArticle(plant, 'LG-712', 'Table leg');
    await writeOrder(plant, '6202', leg, '12.5');
    await writeOrder(plant, '6201', shelf, '120');

    const answer = await (await clientAt(plant)).send<OrdersAnswer>(ordersQuery);

    // quantity is the numeric(18,6) column as decimal text, so no digit passes through a float.
    expect(answer).toEqual({
      status: 200,
      data: {
        planningProductionOrders: [
          {
            number: '6201',
            quantity: '120.000000',
            status: 'planned',
            article: { code: 'SH-210', name: 'Shelf board' },
          },
          {
            number: '6202',
            quantity: '12.500000',
            status: 'planned',
            article: { code: 'LG-712', name: 'Table leg' },
          },
        ],
      },
    });
  });

  it('E02-S04 an order at another plant is not listed', async () => {
    const plant = given.plant();
    const otherPlant = given.plant();
    await writeOrder(plant, '6301', await writeArticle(plant, 'SH-105', 'Shelf board'), '40');
    await writeOrder(
      otherPlant,
      '6302',
      await writeArticle(otherPlant, 'SH-105', 'Shelf board'),
      '40',
    );

    const answer = await (await clientAt(plant)).send('{ planningProductionOrders { number } }');

    expect(answer).toEqual({
      status: 200,
      data: { planningProductionOrders: [{ number: '6301' }] },
    });
  });

  it('ADR0016 indexes the plant and the full default production order cursor', async () => {
    const result = await db.command(fixtureAt(given.plant()), (tx) =>
      tx.query(`select indexdef from pg_indexes
        where schemaname = 'planning' and tablename = 'production_order'`),
    );
    expect(result.rows).toContainEqual({
      indexdef: expect.stringMatching(/using btree \(scope_id, number, id\)$/i),
    });
  });

  it('#77 refuses release pages outside the list kit bounds', async () => {
    const client = await clientAt(given.plant());
    for (const first of [0, 101]) {
      expect(
        await client.send(
          'query($first:Int){planningProductionOrderList(first:$first){totalCount}}',
          { first },
        ),
      ).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
  });

  it('#77 pages matching numbers in order and counts only matches at this plant', async () => {
    const plant = given.plant();
    const other = given.plant();
    const article = await writeArticle(plant, 'MATCH', 'Plate');
    for (const number of ['PO-B', 'OTHER', 'PO-A']) await writeOrder(plant, number, article, '1');
    await writeOrder(other, 'PO-C', await writeArticle(other, 'OTHER', 'Plate'), '1');
    const client = await clientAt(plant);
    const page = (after?: string) =>
      client.send<{ planningProductionOrderList: { pageInfo: { endCursor: string } } }>(
        `query($after:String){planningProductionOrderList(first:1,after:$after,search:"po-"){
          totalCount edges{node{number}} pageInfo{endCursor hasNextPage}
        }}`,
        { after },
      );
    const first = (await page()).data?.planningProductionOrderList;
    expect(first).toMatchObject({
      totalCount: 2,
      edges: [{ node: { number: 'PO-A' } }],
      pageInfo: { hasNextPage: true },
    });
    expect((await page(first?.pageInfo.endCursor)).data?.planningProductionOrderList).toMatchObject(
      {
        totalCount: 2,
        edges: [{ node: { number: 'PO-B' } }],
        pageInfo: { hasNextPage: false },
      },
    );
  });

  it('#77 reads one production order at its plant and hides it elsewhere', async () => {
    const plant = given.plant();
    await writeOrder(plant, 'DETAIL', await writeArticle(plant, 'DETAIL', 'Plate'), '12');
    const {
      rows: [order],
    } = await db.command(fixtureAt(plant), (tx) =>
      tx.query<{ id: string }>('select id from planning.production_order'),
    );
    if (!order) throw new Error('Missing order');
    const local = await clientAt(plant);
    const other = await clientAt(given.plant());
    const query = `query($id:ID!){planningProductionOrder(id:$id){number quantity status article{code}}}`;
    expect(await other.send(query, order)).toMatchObject({
      data: { planningProductionOrder: null },
    });
    expect(await local.send(query, { id: randomUUID() })).toMatchObject({
      data: { planningProductionOrder: null },
    });
    expect(await local.send(query, order)).toMatchObject({
      data: {
        planningProductionOrder: {
          number: 'DETAIL',
          quantity: '12.000000',
          status: 'planned',
          article: { code: 'DETAIL' },
        },
      },
    });
  });

  it('E02-S04 a user whose roles at the plant lack planning.productionOrder:read gets core.forbidden', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const [plant = ''] = plants;
    const [slug = ''] = slugs;
    await writeOrder(plant, '6351', await writeArticle(plant, 'SH-106', 'Shelf board'), '40');
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.article:read'] },
    ]);
    const outsider = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });

    const answer = await outsider.send('{ planningProductionOrders { number } }');
    for (const query of [
      '{planningProductionOrderList(first:1){totalCount edges{node{id}}}}',
      '{planningGanttRows(first:1){edges{node{id span{endAt} jobs{id}}}}}',
      `{planningGanttRows(orderIds:["${randomUUID()}"]){totalCount}}`,
      `{planningGanttJobs(orderIds:["${randomUUID()}"]){id}}`,
      '{planningUnplacedJobOrders(first:1){totalCount}}',
      '{planningBoard(from:"2030-01-01T00:00:00Z",to:"2030-01-02T00:00:00Z"){id}}',
    ]) {
      expect(await outsider.send(query)).toMatchObject({
        data: null,
        errors: [{ extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } }],
      });
    }
    expect(
      await outsider.send(`{planningProductionOrder(id:"${randomUUID()}"){number}}`),
    ).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.forbidden' } }],
    });

    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: `You need planning.productionOrder:read at plant ${plant}`,
          path: ['planningProductionOrders'],
          extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' },
        },
      ],
    });
  });

  it('E02-S04 a user who reads production orders but lacks core.article:read gets the orders with core.forbidden on each article', async () => {
    if (!testApp) throw new Error('the test app did not start');
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const [plant = ''] = plants;
    const [slug = ''] = slugs;
    await writeOrder(plant, '6361', await writeArticle(plant, 'SH-107', 'Shelf board'), '40');
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const orderReader = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });

    const answer = await orderReader.send<OrdersAnswer>(ordersQuery);

    expect(answer).toMatchObject({
      status: 200,
      data: {
        planningProductionOrders: [
          { number: '6361', quantity: '40.000000', status: 'planned', article: null },
        ],
      },
      errors: [
        {
          message: `You need core.article:read at plant ${plant}`,
          path: ['planningProductionOrders', 0, 'article'],
          extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' },
        },
      ],
    });
  });

  it('E02-S04 three orders on three articles resolve their articles with one SQL query', async () => {
    const plant = given.plant();
    const articles = [
      ['DR-330', 'Drawer front'],
      ['DR-331', 'Drawer side'],
      ['DR-332', 'Drawer back'],
    ] as const;
    for (const [index, [code, name]] of articles.entries()) {
      await writeOrder(plant, `640${index + 1}`, await writeArticle(plant, code, name), '8');
    }
    const client = await clientAt(plant);
    if (!testApp) throw new Error('the test app did not start');

    const { result: answer, statements } = await statementsDuring(testApp.app, () =>
      client.send<OrdersAnswer>(ordersQuery),
    );

    expect(answer.data?.planningProductionOrders.map((order) => order.article?.name)).toEqual([
      'Drawer front',
      'Drawer side',
      'Drawer back',
    ]);
    expect(statements.filter((statement) => onArticleTable.test(statement))).toHaveLength(1);
  });
});
