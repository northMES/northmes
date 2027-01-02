// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  givenCompany,
  hostFactory,
  signIn,
  signInAt,
  statementsDuring,
} from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { correlationId } from '../../fixtures/graphql/correlation-id.ts';

function packed(ids: string[]) {
  return Buffer.from(ids.join('').replaceAll('-', ''), 'hex').toString('base64');
}

describe('E07-S09 committed order facts', () => {
  const db = useTestDatabase();
  let app: TestApp;
  beforeAll(async () => {
    app = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });

  async function fixture(extraOrders = 0) {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant) throw new Error('Missing plant');
    const article = await givenArticle(db.ownerUrl, { plants: [plant], code: 'A', name: 'Plate' });
    const context = {
      principal: { type: 'system' as const, id: 'fixture' },
      scopes: [company, plant],
      reason: 'fixture',
    };
    const machine = randomUUID();
    const order = randomUUID();
    await db.command(context, async (tx) => {
      await tx.query(
        `update core.plant set time_zone='Europe/Stockholm',production_day_start='06:00' where id=$1`,
        [plant],
      );
      await tx.query(
        `with grp as (
        insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
        select company_id,id,span,'G','Saws','palette-1','set' from core.scope where id=$1
        returning id,scope_id,scope_span,company_id
      ) insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id)
        select $2,company_id,scope_id,scope_span,'S','Saw',id from grp`,
        [plant, machine],
      );
      await tx.query(
        `insert into planning.production_order(id,scope_id,article_id,number,status,quantity,deadline_date)
        values ($3,$1,$2,'A','released',3,'2030-01-07'),
          (uuidv7(),$1,$2,'B','released',3,null),
          (uuidv7(),$1,$2,'C','released',3,'2030-01-07'),
          (uuidv7(),$1,$2,'D','released',3,'2030-01-07')`,
        [plant, article, order],
      );
      if (extraOrders) {
        await tx.query(
          `insert into planning.production_order(scope_id,article_id,number,status,quantity,deadline_date)
           select $1,$2,'Extra-' || i,'released',3,'2030-01-08'
           from generate_series(1,$3::int) i`,
          [plant, article, extraOrders],
        );
      }
      await tx.query(
        `with ops as (
        insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
          name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
          cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
          send_ahead_quantity)
        select scope_id,id,1,number,'Saw',uuidv7(),1,3,90,90,'SECOND',0,60,0,1,1,0
        from planning.production_order where scope_id=$1 and number<>'D'
        returning id,display_number
      ) insert into planning.job_order(scope_id,production_order_operation_id,quantity)
        select $1,id,3 from ops`,
        [plant],
      );
      await tx.query(
        `update planning.job_order set equipment_id=$1,setup_start_at='2030-01-07T08:00Z',
        run_start_at='2030-01-07T08:04Z',end_at='2030-01-07T08:08Z',cycle_time_s=60,pieces_per_cycle=2,
        cycle_time_entry_value=60,cycle_time_entry_unit='PIECES_PER_HOUR',
        cycles_per_piece=1,retool_time_s=180,fixed_time_s=60,planning_factor=0.5,planned_run_s=240
        where production_order_operation_id in
        (select id from planning.production_order_operation where scope_id=$2 and display_number in ('A','B','Extra-1'))`,
        [machine, plant],
      );
    });
    const headers = await signInAt(app.app, db.ownerUrl, plant);
    return {
      client: gqlClient(await app.app.getUrl(), { headers }),
      company,
      plant,
      order,
      context,
      machine,
      article,
      slug,
    };
  }

  it('accepts both full job filters and counts each facet without its own selection', async () => {
    const { client, article, machine } = await fixture();
    const others = Array.from({ length: 1999 }, () => randomUUID());
    const query = `query($m:String!, $a:String!) {
      planningJobOrders(equipmentPacked:$m,articlePacked:$a){totalCount}
      machines:planningJobOrderFacets(field:"equipment",equipmentPacked:$m,articlePacked:$a){value count}
      articles:planningJobOrderFacets(field:"article",equipmentPacked:$m,articlePacked:$a){value code count}
      statuses:planningJobOrderFacets(field:"status",equipmentPacked:$m,articlePacked:$a){value count}
    }`;
    const result = await client.send(query, {
      m: packed([...others, machine]),
      a: packed([...others, article]),
    });
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      planningJobOrders: { totalCount: 2 },
      machines: expect.arrayContaining([
        { value: 'none', count: 1 },
        { value: machine, count: 2 },
      ]),
      articles: [{ value: article, code: 'A', count: 2 }],
      statuses: expect.arrayContaining([{ value: 'planned', count: 2 }]),
    });
    expect(
      await client.send(query, { m: `none:${packed(others)}`, a: packed([article]) }),
    ).toMatchObject({ data: { planningJobOrders: { totalCount: 1 } } });
    expect(await client.send(query, { m: packed(others), a: packed([article]) })).toMatchObject({
      data: { articles: [{ value: article, code: 'A', count: 0 }] },
    });
  });

  it('rejects malformed, oversized and conflicting compact job filters', async () => {
    const { client, article, machine } = await fixture();
    const full = Array<string>(2000).fill(machine);
    for (const args of [
      `articlePacked:""`,
      `articlePacked:"${packed([article])}!"`,
      `equipmentPacked:"AQ=="`,
      `articlePacked:"${Buffer.alloc(16, 1).toString('base64')}"`,
      `articlePacked:"none:${packed([article])}"`,
      `equipmentPacked:"none:${packed(full)}"`,
      `equipmentPacked:"${packed([...full, machine])}"`,
      `articlePacked:"${packed([...full, article])}"`,
      `articlePacked:"${packed([article])}",articleIds:["${article}"]`,
      `equipmentPacked:"${packed([machine])}",equipmentIds:["none"]`,
    ]) {
      const result = await client.send(`{planningJobOrders(${args}){totalCount}}`);
      expect(result.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    }
    for (const args of [
      `articlePacked:"${packed([article])}",articleId:"${article}"`,
      `equipmentPacked:"${packed([machine])}",equipmentId:"none"`,
    ]) {
      const result = await client.send(`{planningJobOrders(${args}){totalCount}}`);
      expect(result.errors?.[0]?.extensions?.code).toBe('BAD_USER_INPUT');
    }
    const facet = await client.send(
      `{planningJobOrderFacets(field:"article",articlePacked:"${packed([article])}",articleIds:["${article}"]){count}}`,
    );
    expect(facet.errors?.[0]?.extensions).toMatchObject({
      code: 'BAD_USER_INPUT',
      errorCode: 'planning.job_order.invalid_packed_filter',
    });
  });

  it('keeps authorized status counts when sibling facets are forbidden or invalid', async () => {
    const { plant, slug } = await fixture();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const reader = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': String(slug) },
    });
    const result = await reader.send(`{
      machines:planningJobOrderFacets(field:"equipment"){value count}
      statuses:planningJobOrderFacets(field:"status"){value count}
      invalid:planningJobOrderFacets(field:"status",statuses:["unknown"]){value count}
    }`);
    expect(result.data).toMatchObject({
      machines: null,
      statuses: expect.arrayContaining([{ value: 'planned', count: 3 }]),
      invalid: null,
    });
    expect(result.errors).toHaveLength(2);
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        path: ['machines'],
        extensions: expect.objectContaining({ code: 'FORBIDDEN' }),
      }),
    );
    expect(result.errors).toContainEqual(
      expect.objectContaining({
        path: ['invalid'],
        extensions: expect.objectContaining({
          code: 'BAD_USER_INPUT',
          errorCode: 'planning.job_order.invalid_filters',
        }),
      }),
    );
  });

  it('ADR0091 searches active assigned articles only with article read access', async () => {
    const { client, context, company, plant, slug, article, order } = await fixture();
    const part = await givenArticle(db.ownerUrl, {
      company,
      allPlants: true,
      code: 'AX-78',
      name: 'Bracket',
    });
    await db.command(context, (tx) =>
      tx.query('update planning.production_order set article_id=$1 where id=$2', [part, order]),
    );
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const reader = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': String(slug) },
    });
    const query = `query($q:String!){
      jobs:planningJobOrders(first:1,search:$q){totalCount edges{node{displayNumber}}}
      status:planningJobOrderFacets(field:"status",search:$q){value count}
    }`;
    const none = { data: { jobs: { totalCount: 0, edges: [] }, status: [] } };
    for (const q of ['x-7', 'AcKe']) {
      expect(await reader.send(query, { q })).toMatchObject(none);
    }
    expect(await reader.send(query, { q: 'saW' })).toMatchObject({
      data: { jobs: { totalCount: 3 }, status: [{ value: 'planned', count: 3 }] },
    });
    for (const q of ['x-7', 'AcKe']) {
      expect(await client.send(query, { q })).toMatchObject({
        data: {
          jobs: { totalCount: 1, edges: [{ node: { displayNumber: 'A' } }] },
          status: [{ value: 'planned', count: 1 }],
        },
      });
    }
    expect(await client.send(query, { q: 'LatE' })).toMatchObject({
      data: {
        jobs: { totalCount: 2, edges: [{ node: { displayNumber: 'B' } }] },
        status: [{ value: 'planned', count: 2 }],
      },
    });
    expect(
      await client.send(`{
      jobs:planningJobOrders(search:"ack",late:true,orderBy:[{field:DELAY}]){totalCount}
      counts:planningJobOrderFacets(field:"article",search:"ack",late:true){value count}
      filtered:planningJobOrders(search:"ack",articleIds:["${article}"]){totalCount}
    }`),
    ).toMatchObject({
      data: {
        jobs: { totalCount: 1 },
        counts: [{ value: part, count: 1 }],
        filtered: { totalCount: 0 },
      },
    });
    await db.command(context, async (tx) => {
      await tx.query('update core.article set archived_at=now() where id=$1', [part]);
      await tx.query('delete from core.article_plant where article_id=$1', [article]);
    });
    expect(await client.send(query, { q: 'ack' })).toMatchObject(none);
    expect(await client.send(query, { q: 'plate' })).toMatchObject(none);
    expect(await client.send(query, { q: 'Saw' })).toMatchObject({
      data: { jobs: { totalCount: 3 } },
    });
  });

  it('ADR0091 pages by machine code or Stockholm setup date and counts before seeking', async () => {
    const { client, context, machine } = await fixture(1);
    await db.command(context, async (tx) => {
      await tx.query(
        `with bench as (
        insert into core.equipment(company_id,scope_id,scope_span,code,name,equipment_group_id)
        select company_id,scope_id,scope_span,'B','Zinc',equipment_group_id from core.equipment where id=$1 returning id
      ) update planning.job_order set equipment_id=(select id from bench),
        setup_start_at='2030-01-06T23:15Z' where production_order_operation_id in
        (select id from planning.production_order_operation where display_number='B')`,
        [machine],
      );
      await tx.query(`update planning.job_order set setup_start_at='2030-01-06T22:15Z'
        where production_order_operation_id in
        (select id from planning.production_order_operation where display_number='Extra-1')`);
    });
    const page = async (field: string, slice: string) => {
      const result = await client.send<{
        planningJobOrders: {
          edges: {
            cursor: string;
            node: { displayNumber: string; groupCount: number; startDayTimeZone: string | null };
          }[];
        };
      }>(`{planningJobOrders(${slice},orderBy:[{field:${field}},{field:NUMBER,direction:DESC}]){
        edges{cursor node{displayNumber groupCount startDayTimeZone}}}}`);
      expect(result.errors).toBeUndefined();
      const edges = result.data?.planningJobOrders.edges ?? [];
      expect(edges[0]?.node.startDayTimeZone).toBe(
        field === 'START_DAY' ? 'Europe/Stockholm' : null,
      );
      return {
        cursor: edges.at(-1)?.cursor,
        rows: edges.map(({ node }) => [node.displayNumber, node.groupCount]),
      };
    };
    const reverse = await page('EQUIPMENT,direction:DESC', 'first:4');
    expect(reverse.rows).toEqual([
      ['Extra-1', 2],
      ['A', 2],
      ['B', 1],
      ['C', 1],
    ]);
    const first = await page('EQUIPMENT', 'first:2');
    expect(first.rows).toEqual([
      ['B', 1],
      ['Extra-1', 2],
    ]);
    expect((await page('EQUIPMENT', `after:"${first.cursor}"`)).rows).toEqual([
      ['A', 2],
      ['C', 1],
    ]);
    const day = await page('START_DAY', 'first:3');
    expect(day.rows).toEqual([
      ['Extra-1', 1],
      ['B', 2],
      ['A', 2],
    ]);
    expect((await page('START_DAY', `before:"${day.cursor}",last:1`)).rows).toEqual([['B', 2]]);
    expect((await page('START_DAY', 'search:"Extra"')).rows).toEqual([['Extra-1', 1]]);
    expect((await page('EQUIPMENT', 'search:"Extra"')).rows).toEqual([['Extra-1', 1]]);
  });

  it('#86 pages open jobs at this plant by start, with unplaced jobs last in both directions', async () => {
    const { client, context, plant, slug, article, machine, order } = await fixture();
    const other = await fixture();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const reader = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': String(slug) },
    });
    for (const filter of [
      'orderBy:[{field:EQUIPMENT}]',
      'orderBy:[{field:START_DAY}]',
      `articleId:"${article}"`,
      `equipmentId:"${machine}"`,
      `articleIds:["${article}"]`,
      `equipmentIds:["none","${machine}"]`,
      `equipmentPacked:"${packed([machine])}"`,
      `articlePacked:"${packed([article])}"`,
    ]) {
      const result = await reader.send(`{planningJobOrders(${filter}){totalCount}}`);
      expect(result.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    }
    for (const field of ['article', 'equipment']) {
      const result = await reader.send(`{planningJobOrderFacets(field:"${field}"){value count}}`);
      expect(result.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
    }
    const page = async (args: string) => {
      const result = await client.send<{
        planningJobOrders: {
          edges: { node: { displayNumber: string } }[];
          totalCount: number;
          pageInfo: { endCursor: string };
        };
      }>(`{planningJobOrders(${args}){totalCount edges{node{displayNumber}} pageInfo{endCursor}}}`);
      expect(result.errors).toBeUndefined();
      const list = result.data?.planningJobOrders;
      return {
        numbers: list?.edges.map(({ node }) => node.displayNumber),
        total: list?.totalCount,
        cursor: list?.pageInfo.endCursor,
      };
    };
    expect(await page('first:3')).toMatchObject({ numbers: ['A', 'B', 'C'], total: 3 });
    expect(await page(`articleId:"${other.article}"`)).toMatchObject({ total: 0 });
    await db.command(context, async (tx) => {
      await tx.query(`update planning.production_order set number='Special' where id=$1`, [order]);
      await tx.query(`update planning.job_order set setup_start_at='2029-12-01T08:00Z',
        end_at='2030-01-07T09:00Z'
        where production_order_operation_id in
        (select id from planning.production_order_operation where display_number='B')`);
    });
    expect(await page('first:3')).toMatchObject({ numbers: ['B', 'A', 'C'] });
    expect((await page('orderBy:[{field:END}]')).numbers).toEqual(['A', 'B', 'C']);
    const byEnd = 'orderBy:[{field:END,direction:DESC}]';
    const latest = await page(`first:1,${byEnd}`);
    expect(latest.numbers).toEqual(['B']);
    expect((await page(`after:"${latest.cursor}",${byEnd}`)).numbers).toEqual(['A', 'C']);
    const desc = 'orderBy:[{field:START,direction:DESC}]';
    const first = await page(`first:2,${desc}`);
    expect(first.numbers).toEqual(['A', 'B']);
    expect((await page(`after:"${first.cursor}",${desc}`)).numbers).toEqual(['C']);
    expect((await page(`search:"pec",equipmentId:"${machine}"`)).numbers).toEqual(['A']);
    expect((await page('search:"sAw",equipmentId:"none"')).numbers).toEqual(['C']);
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity,status)
      select scope_id,id,1,'finished' from planning.production_order_operation where production_order_id=$1`,
        [order],
      ),
    );
    expect(await page('first:4')).toMatchObject({ total: 3 });
    expect(await page('status:"finished"')).toMatchObject({ total: 1 });
    expect(
      await client.send(`{
      status:planningJobOrderFacets(field:"status",statuses:["finished"],equipmentIds:["none"]){value count}
      article:planningJobOrderFacets(field:"article",articleIds:["${other.article}"]){value count code}
      empty:planningJobOrderFacets(field:"article",search:"no-such-job",articleIds:["${article}","${other.article}"]){value count code}
      machine:planningJobOrderFacets(field:"equipment",equipmentIds:["none"],search:"pec"){value count}
    }`),
    ).toMatchObject({
      data: {
        status: expect.arrayContaining([
          { value: 'finished', count: 1 },
          { value: 'planned', count: 1 },
        ]),
        article: [{ value: article, count: 3, code: 'A' }],
        empty: [{ value: article, count: 0, code: 'A' }],
        machine: [{ value: machine, count: 1 }],
      },
    });
    const choices = `statuses:["planned","finished"],articleIds:["${other.article}","${article}"],equipmentIds:["none","${machine}"]`;
    expect(await page(`first:1,${choices}`)).toMatchObject({ total: 4, numbers: ['B'] });
    expect(
      await page(`equipmentIds:["none","${other.machine}"],statuses:["planned","paused"]`),
    ).toMatchObject({ numbers: ['C'] });
    expect((await page(`productionOrderId:"${order}"`)).numbers).toEqual(['A', 'A']);
  });

  it('#94 requires production order read access for timing sorts and operation waits', async () => {
    const { plant, slug, order } = await fixture();
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.article:read'] },
    ]);
    const reader = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': String(slug) },
    });
    const result = await reader.send('{planningJobOrders(orderBy:[{field:DELAY}]){totalCount}}');
    const detail = await reader.send(
      `{planningOrderLateDetails(id:"${order}"){facts{hardLockedJobOrderIds} operations{waitWorkingS}}}`,
    );
    expect(detail.errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
      errorCode: 'core.forbidden',
    });
    expect(result.errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
      errorCode: 'core.forbidden',
    });
  });

  it('#94 pages tied plant deadlines and missing values in both directions', async () => {
    const { client } = await fixture();
    for (const direction of ['ASC', 'DESC']) {
      const sort = `orderBy:[{field:DEADLINE,direction:${direction}}]`;
      const page = async (args: string) => {
        const result = await client.send<{
          planningJobOrders: { edges: { cursor: string; node: { displayNumber: string } }[] };
        }>(`{planningJobOrders(${sort},${args}){edges{cursor node{displayNumber}}}}`);
        expect(result.errors).toBeUndefined();
        return result.data?.planningJobOrders.edges ?? [];
      };
      const first = await page('first:1');
      expect(first.map((e) => e.node.displayNumber)).toEqual(['A']);
      const rest = await page(`after:"${first[0]?.cursor}"`);
      expect(rest.map((e) => e.node.displayNumber)).toEqual(['C', 'B']);
      const previous = await page(`last:1,before:"${rest[1]?.cursor}"`);
      expect(previous.map((e) => e.node.displayNumber)).toEqual(['C']);
    }
  });

  it('#94 walks tied and unknown delays forward and backward in both sort directions', async () => {
    const { client, context } = await fixture(2);
    await db.command(context, (tx) =>
      tx.query(`update planning.production_order set deadline_date='2030-01-07' where number='B'`),
    );
    // Extra-1 is on time, A and B have equal positive delays, C and Extra-2 are unplaced.
    for (const direction of ['ASC', 'DESC']) {
      const expected =
        direction === 'ASC'
          ? ['Extra-1', 'A', 'B', 'C', 'Extra-2']
          : ['A', 'B', 'Extra-1', 'C', 'Extra-2'];
      for (const backward of [false, true]) {
        const slice = backward ? 'last:1,before:$cursor' : 'first:1,after:$cursor';
        const query = `query($cursor:String){
          planningJobOrders(${slice},orderBy:[{field:DELAY,direction:${direction}}]){
            edges{cursor node{displayNumber}}
          }
        }`;
        const page = (cursor: string | null) =>
          client.send<{
            planningJobOrders: { edges: { cursor: string; node: { displayNumber: string } }[] };
          }>(query, { cursor });
        let cursor: string | null = null;
        for (const number of backward ? expected.toReversed() : expected) {
          const result = await page(cursor);
          expect(result.errors).toBeUndefined();
          const edges = result.data?.planningJobOrders.edges;
          expect(edges?.map((e) => e.node.displayNumber)).toEqual([number]);
          cursor = edges?.[0]?.cursor ?? null;
        }
        expect(await page(cursor)).toMatchObject({
          data: { planningJobOrders: { edges: [] } },
        });
      }
    }
  });

  it('#94 returns a masked limit error above 5,000 matching orders and accepts exactly 5,000', async () => {
    const { client, context } = await fixture(4998);
    const query = `query($late:Boolean){
      planningJobOrders(first:1,late:$late,orderBy:[{field:DELAY}]){totalCount}
    }`;
    // B has no deadline date, so the late filter considers exactly 5,000 orders.
    expect(await client.send(query, { late: true })).toMatchObject({
      data: { planningJobOrders: { totalCount: 1 } },
    });
    await db.command(context, (tx) =>
      tx.query(`update planning.production_order set deadline_date='2030-01-07' where number='B'`),
    );
    for (const late of [null, true]) {
      const result = await client.send(query, { late });
      expect(result.errors?.[0]?.extensions).toEqual({
        code: 'BAD_USER_INPUT',
        errorCode: 'planning.job_order_limit',
        correlationId,
      });
      expect(JSON.stringify(result)).not.toMatch(
        /planning\.production_order|orderTimings|stacktrace/i,
      );
    }
  });

  it('ADR0091 keeps a narrowed late page when the machine count exceeds the timing limit', async () => {
    const { client, machine, article, context } = await fixture(4998);
    const query = `query($machines:[ID!]){
      planningJobOrders(first:1,late:true,equipmentIds:$machines){totalCount edges{node{displayNumber}}}
      machines:planningJobOrderFacets(field:"equipment",late:true){value count}
      articles:planningJobOrderFacets(field:"article",late:true,equipmentIds:$machines){value count}
      statuses:planningJobOrderFacets(field:"status",late:true,equipmentIds:$machines){value count}
    }`;
    const start = performance.now();
    const { result, byClient } = await statementsDuring(app.app, () => client.send(query));
    console.log(
      `5,000 orders, late page and three facets: ${Math.round(performance.now() - start)} ms`,
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toMatchObject({
      planningJobOrders: { totalCount: 1 },
      machines: [{ value: machine, count: 1 }],
      articles: [{ value: article, count: 1 }],
      statuses: [{ value: 'planned', count: 1 }],
    });
    await db.command(context, (tx) =>
      tx.query(`update planning.production_order set deadline_date='2030-01-07' where number='B'`),
    );
    const narrowed = await client.send(query, { machines: [machine] });
    expect(narrowed.errors).toBeUndefined();
    expect(narrowed.data).toMatchObject({
      planningJobOrders: { totalCount: 2, edges: [{ node: { displayNumber: 'A' } }] },
      machines: null,
      articles: [{ value: article, count: 2 }],
      statuses: [{ value: 'planned', count: 2 }],
    });
    // One saved schedule read for the page and one for the three menus.
    expect(
      byClient.flat().filter((s) => s.includes('group by "op"."production_order_id"')).length,
    ).toBe(2);
    const grouped = await client.send(
      `query($machines:[ID!]){
      planningJobOrders(first:1,late:true,equipmentIds:$machines,orderBy:[{field:EQUIPMENT},{field:START}]){
        totalCount edges{node{displayNumber groupCount}}
      }
      machines:planningJobOrderFacets(field:"equipment",late:true){value count}
    }`,
      { machines: [machine] },
    );
    expect(grouped.errors).toBeUndefined();
    expect(grouped.data).toMatchObject({
      planningJobOrders: {
        totalCount: 2,
        edges: [{ node: { displayNumber: 'A', groupCount: 2 } }],
      },
      machines: null,
    });
  });

  it('ADR0091 counts every matching job for an article before the first page loads', async () => {
    const { client, article, machine } = await fixture(4997);
    expect(
      await client.send('{planningJobOrderFacets(field:"article"){value count code}}'),
    ).toMatchObject({
      data: { planningJobOrderFacets: [{ value: article, count: 5000, code: 'A' }] },
    });
    const start = performance.now();
    const result = await client.send(`{
        jobs:planningJobOrders(first:1,search:"pLaT"){totalCount edges{node{displayNumber}} pageInfo{hasNextPage}}
        articles:planningJobOrderFacets(field:"article",search:"pLaT"){value count}
        machines:planningJobOrderFacets(field:"equipment",search:"pLaT"){value count}
        statuses:planningJobOrderFacets(field:"status",search:"pLaT"){value count}
      }`);
    console.log(
      `5,000 jobs, article search and three GraphQL facets: ${Math.round(performance.now() - start)} ms`,
    );
    expect(result).toMatchObject({
      data: {
        jobs: {
          totalCount: 5000,
          edges: [{ node: { displayNumber: 'A' } }],
          pageInfo: { hasNextPage: true },
        },
        articles: [{ value: article, count: 5000 }],
        machines: expect.arrayContaining([
          { value: machine, count: 3 },
          { value: 'none', count: 4997 },
        ]),
        statuses: [{ value: 'planned', count: 5000 }],
      },
    });
  });

  it('#94 sorts complete orders before paging and includes deadline-free orders unless filtering by late', async () => {
    const { client, context, order } = await fixture();
    const numbers = async (field: string, direction: string, filter = '') => {
      const result = await client.send<{
        planningJobOrders: { edges: { node: { displayNumber: string } }[] };
      }>(`{planningJobOrders(orderBy:[{field:${field},direction:${direction}}] ${filter}){
        edges{node{displayNumber}}
      }}`);
      expect(result.errors).toBeUndefined();
      return result.data?.planningJobOrders.edges.map((e) => e.node.displayNumber);
    };
    await db.command(context, (tx) =>
      tx.query(
        `update planning.job_order set end_at='2030-01-07T08:10Z'
       where production_order_operation_id in
       (select id from planning.production_order_operation where production_order_id=$1)`,
        [order],
      ),
    );
    expect(await numbers('PLANNED_END', 'ASC')).toEqual(['B', 'A', 'C']);
    expect(await numbers('PLANNED_END', 'DESC')).toEqual(['A', 'B', 'C']);
    expect(await numbers('DELAY', 'ASC')).toEqual(['A', 'B', 'C']);
    await db.command(context, (tx) =>
      tx.query(
        `update planning.production_order set deadline_date='2030-01-07',
       deadline_time=case when number='B' then time '08:45' else time '09:00' end`,
      ),
    );
    expect(await numbers('DELAY', 'DESC', 'first:1 late:true')).toEqual(['B']);
    expect(await numbers('DELAY', 'ASC')).toEqual(['A', 'B', 'C']);
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity,status)
       select scope_id,id,1,'finished' from planning.production_order_operation where production_order_id=$1`,
        [order],
      ),
    );
    expect(await numbers('PLANNED_END', 'DESC')).toEqual(['B', 'A', 'C']);
    expect(await numbers('DELAY', 'ASC')).toEqual(['B', 'A', 'C']);
    expect(await numbers('DELAY', 'DESC', 'late:true')).toEqual(['B']);
  });

  it('#86 tests lateness on the complete saved order in the page snapshot', async () => {
    const { client, context, machine, order } = await fixture();
    const query = `query($late:Boolean!,$machine:ID!){
      planningJobOrders(first:1,late:$late,equipmentId:$machine){
        totalCount edges{node{displayNumber productionOrder{lateFacts{late}}}}
      }
    }`;
    const read = (late: boolean) => client.send(query, { late, machine });
    expect(
      await client.send(`{planningJobOrders(late:true,orderBy:[{field:START_DAY},{field:DELAY}]){
      edges{node{displayNumber groupCount}}}}`),
    ).toMatchObject({
      data: { planningJobOrders: { edges: [{ node: { displayNumber: 'A', groupCount: 1 } }] } },
    });
    const lateCounts = `{planningJobOrderFacets(field:"status",late:true,equipmentIds:["${machine}"]){value count}}`;
    expect(await client.send(lateCounts)).toMatchObject({
      data: { planningJobOrderFacets: [{ value: 'planned', count: 1 }] },
    });
    const { result, byClient } = await statementsDuring(app.app, () => read(true));
    expect(result).toMatchObject({
      data: {
        planningJobOrders: {
          totalCount: 1,
          edges: [{ node: { displayNumber: 'A', productionOrder: { lateFacts: { late: true } } } }],
        },
      },
    });
    const connection = byClient.find((queries) => queries.some((s) => /repeatable read/i.test(s)));
    if (!connection) throw new Error('No repeatable read transaction for the page');
    const snapshot = connection.slice(connection.findIndex((s) => /repeatable read/i.test(s)));
    const end = snapshot.findIndex((s) => /^(commit|rollback)/i.test(s));
    expect(snapshot[end]).toMatch(/^commit/i);
    const facts = snapshot.findIndex((s) => s.includes('fixedJobOrderIds'));
    expect(facts).toBeGreaterThan(0);
    expect(facts).toBeLessThan(end);
    expect(await read(false)).toMatchObject({ data: { planningJobOrders: { totalCount: 0 } } });
    await db.command(context, async (tx) => {
      await tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity)
        select scope_id,id,1 from planning.production_order_operation where production_order_id=$1`,
        [order],
      );
      await tx.query(
        `update planning.production_order set deadline_date='2030-01-07',deadline_time='09:08' where number='B'`,
      );
    });
    expect(await read(true)).toMatchObject({ data: { planningJobOrders: { totalCount: 0 } } });
    expect(await client.send(lateCounts)).toMatchObject({ data: { planningJobOrderFacets: [] } });
    expect(await read(false)).toMatchObject({
      data: { planningJobOrders: { totalCount: 1, edges: [{ node: { displayNumber: 'B' } }] } },
    });
  });

  const facts = `{planningProductionOrders { number routingSnapshotStatus lateFacts {
    asOf deadlineAt deadlineRule plannedEndAt late delayS slackS forwardFallback
  }}}`;
  it('uses the last overnight shift end, gives explicit times precedence and leaves closed days unresolved', async () => {
    const { client, context, plant } = await fixture();
    await db.command(context, async (tx) => {
      await tx.query(
        `insert into core.settings_change(scope_id,module_id,version,overrides,actor_id,reason)
        values ($1,'planning',1,'{"deadlineRule":"endOfShift"}',uuidv7(),'fixture')`,
        [plant],
      );
      await tx.query(
        `with c as (
        insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true) returning id
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select $1,id,'2030-01-07',1,'anchored' from c returning id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select $1,id,0,1,1,'21:00','05:00' from v`,
        [plant],
      );
      await tx.query(
        `update planning.production_order set deadline_date='2030-01-07',deadline_time='09:08' where number='B'`,
      );
      await tx.query(
        `update planning.production_order set deadline_date='2030-01-08' where number='C'`,
      );
    });
    const rows = await client.send(`{planningGanttRows(first:2,withJobsOnly:true,
      orderBy:[{field:DEADLINE},{field:PRIORITY},{field:NUMBER}]){
      totalCount edges{node{order{number} firstSetupStartAt lastEndAt}}
    }}`);
    expect(rows.data).toEqual({
      planningGanttRows: {
        totalCount: 3,
        edges: ['B', 'A'].map((number) => ({
          node: {
            order: { number },
            firstSetupStartAt: '2030-01-07T08:00:00.000Z',
            lastEndAt: '2030-01-07T08:08:00.000Z',
          },
        })),
      },
    });
    const sorted = await client.send(`{planningJobOrders(orderBy:[{field:DEADLINE}]){
      edges{node{displayNumber}}
    }}`);
    expect(sorted.data).toEqual({
      planningJobOrders: {
        edges: ['B', 'A', 'C'].map((displayNumber) => ({ node: { displayNumber } })),
      },
    });
    expect(await client.send(facts)).toMatchObject({
      data: {
        planningProductionOrders: [
          {
            number: 'A',
            lateFacts: {
              deadlineRule: 'endOfShift',
              deadlineAt: '2030-01-08T04:00:00.000Z',
              late: false,
              delayS: 0,
              slackS: 71520,
            },
          },
          {
            number: 'B',
            lateFacts: {
              deadlineRule: 'explicit',
              deadlineAt: '2030-01-07T08:08:00.000Z',
              late: false,
              delayS: 0,
              slackS: 0,
            },
          },
          { number: 'C', lateFacts: { deadlineAt: null, slackS: null } },
          { number: 'D' },
        ],
      },
    });
  });

  it('#1110 resolves explicit midnight and overnight shifts across Stockholm clock changes', async () => {
    const { client, context, plant } = await fixture();
    await db.command(context, async (tx) => {
      await tx.query(
        `insert into core.settings_change(scope_id,module_id,version,overrides,actor_id,reason)
         values ($1,'planning',1,'{"deadlineRule":"endOfShift"}',uuidv7(),'fixture')`,
        [plant],
      );
      await tx.query(
        `with c as (
          insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true) returning id
        ), v as (
          insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
          select $1,id,'2030-01-07',1,'anchored' from c returning id
        ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
          select $1,id,0,6,1,'21:00','05:00' from v`,
        [plant],
      );
      await tx.query(
        `update planning.production_order set
          deadline_date=case number when 'A' then date '2030-03-30' when 'B' then date '2030-10-26' else date '2030-03-31' end,
          deadline_time=case when number='C' then time '00:00' end
         where scope_id=$1`,
        [plant],
      );
    });
    expect(await client.send(facts)).toMatchObject({
      data: {
        planningProductionOrders: [
          {
            number: 'A',
            lateFacts: { deadlineRule: 'endOfShift', deadlineAt: '2030-03-31T03:00:00.000Z' },
          },
          {
            number: 'B',
            lateFacts: { deadlineRule: 'endOfShift', deadlineAt: '2030-10-27T04:00:00.000Z' },
          },
          {
            number: 'C',
            lateFacts: { deadlineRule: 'explicit', deadlineAt: '2030-03-30T23:00:00.000Z' },
          },
          { number: 'D', lateFacts: { deadlineAt: null } },
        ],
      },
    });
  });

  it('leaves the end and lateness unknown when only part of the order is placed', async () => {
    const { client, context, order } = await fixture();
    const query = `query ($id:ID!) {
      planningProductionOrder(id:$id){lateFacts{late plannedEndAt slackS}}
    }`;
    expect(await client.send(query, { id: order })).toMatchObject({
      data: {
        planningProductionOrder: { lateFacts: { late: true } },
      },
    });
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity)
      select scope_id,id,1 from planning.production_order_operation where production_order_id=$1`,
        [order],
      ),
    );
    expect(await client.send(query, { id: order })).toMatchObject({
      data: {
        planningProductionOrder: { lateFacts: { late: null, plannedEndAt: null, slackS: null } },
      },
    });
  });
  it('#1110 attributes a shared overlap to both saved orders until each job is saved again', async () => {
    const { client, context, plant } = await fixture();
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.schedule_commit(scope_id,actor_id,revision,source,job_order_ids,conflicts,reason)
       select $1,uuidv7(),1,'draft',array[a.id,b.id],
         jsonb_build_array(jsonb_build_object('jobOrderId',a.id,'otherId',b.id,'kind','OVERLAP')),
         'Overlap confirmed'
       from planning.job_order_detail a join planning.job_order_detail b on a.scope_id=b.scope_id
       where a.scope_id=$1 and a.display_number='A' and b.display_number='B'`,
        [plant],
      ),
    );
    const query = `{planningProductionOrders{number lateFacts{confirmedConflictKinds}}}`;
    const expected = (second: string[]) => ({
      data: {
        planningProductionOrders: [
          { number: 'A', lateFacts: { confirmedConflictKinds: ['OVERLAP'] } },
          { number: 'B', lateFacts: { confirmedConflictKinds: second } },
          { number: 'C', lateFacts: { confirmedConflictKinds: [] } },
          { number: 'D', lateFacts: { confirmedConflictKinds: [] } },
        ],
      },
    });
    expect(await client.send(query)).toMatchObject(expected(['OVERLAP']));
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.schedule_commit(scope_id,actor_id,revision,source,job_order_ids,conflicts)
       select $1,uuidv7(),2,'draft',array[id],'[]' from planning.job_order_detail
       where scope_id=$1 and display_number='B'`,
        [plant],
      ),
    );
    expect(await client.send(query)).toMatchObject(expected([]));
  });

  it('#86 reads a single saved order with the first working hour as wait and setup excluded from run', async () => {
    const { client, context, plant, order } = await fixture(23);
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
          insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true) returning id
        ), v as (
          insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
          select $1,id,date_trunc('week',core.clock_now() at time zone 'Europe/Stockholm')::date + 14,1,'anchored'
          from c returning id
        ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
          select $1,id,0,1,1,'08:00','16:00' from v`,
        [plant],
      );
      await tx.query(
        `with placement as (
          select (effective_from + time '09:00') at time zone 'Europe/Stockholm' as start
          from core.calendar_version where scope_id=$1
        ) update planning.job_order j set setup_start_at=p.start,
          run_start_at=p.start+interval '4 minutes', end_at=p.start+interval '8 minutes'
          from placement p, planning.production_order_operation op
          where op.id=j.production_order_operation_id and op.production_order_id=$2`,
        [plant, order],
      );
    });
    const read = `planningOrderLateDetails(id:"${order}"){
      facts{asOf hardLockedJobOrderIds confirmedConflictKinds} operations{sequence waitWorkingS plannedRunS}
    }`;
    const { result, byClient } = await statementsDuring(app.app, () =>
      client.send(`{a:${read} b:${read.replace(order, order.toUpperCase())}}`),
    );
    const detail = {
      facts: { asOf: expect.any(String), hardLockedJobOrderIds: [], confirmedConflictKinds: [] },
      operations: [{ sequence: 1, waitWorkingS: 3600, plannedRunS: 240 }],
    };
    expect(result.data).toEqual({ a: detail, b: detail });
    const statements = byClient.flat();
    expect(statements.filter((s) => /repeatable read/i.test(s))).toHaveLength(1);
    const connection = byClient.find((queries) => queries.some((s) => /repeatable read/i.test(s)));
    if (!connection) throw new Error('Missing detail transaction');
    const snapshot = connection.slice(connection.findIndex((s) => /repeatable read/i.test(s)));
    const end = snapshot.findIndex((s) => /^commit/i.test(s));
    expect(end).toBeGreaterThan(0);
    for (const marker of [
      'fixedJobOrderIds',
      'hardLockedJobOrderIds',
      'job_order_detail',
      'calendar_shift',
      'schedule_commit',
    ]) {
      const queries = statements.filter((s) => s.includes(marker));
      expect(queries.length).toBeGreaterThan(0);
      expect(snapshot.slice(0, end).filter((s) => s.includes(marker))).toEqual(queries);
    }
    expect(statements.filter((s) => s.includes('job_order_detail'))).toHaveLength(1);
    expect(
      (
        await client.send(`{
      planningProductionOrders { lateFacts { operationTimes { sequence plannedRunS } } }
      ${read}
    }`)
      ).data,
    ).toMatchObject({ planningProductionOrders: { length: 27 }, planningOrderLateDetails: detail });
    const costly = await client.send(`{a:${read} b:${read} c:${read}}`);
    expect(costly.errors?.[0]?.extensions?.errorCode).toBe('core.operation_too_costly');
  });

  it('#86 counts every non-cancelled sibling on a locked operation independently of status and reservation', async () => {
    const { context, plant, slug, order } = await fixture();
    const sibling = randomUUID();
    const planned = await db.command(context, async (tx) => {
      await tx.query(
        `update planning.production_order_operation set is_locked=true where production_order_id=$1`,
        [order],
      );
      const { rows } = await tx.query<{ id: string }>(
        `select id from planning.job_order_detail where scope_id=$1 and display_number='A'`,
        [plant],
      );
      await tx.query(
        `insert into planning.job_order(id,scope_id,production_order_operation_id,quantity,status)
         select $2,scope_id,id,1,'paused' from planning.production_order_operation where production_order_id=$1
         union all select uuidv7(),scope_id,id,1,'cancelled' from planning.production_order_operation where production_order_id=$1`,
        [order, sibling],
      );
      await tx.query(
        `with ops as (
         insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
          name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
          cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
          send_ahead_quantity,is_locked)
         values ($1,$2,2,'A.2','Empty',uuidv7(),1,3,90,90,'SECOND',0,60,0,1,1,0,true),
                ($1,$2,3,'A.3','Pack',uuidv7(),1,3,90,90,'SECOND',0,60,0,1,1,0,false)
         returning id,is_locked
         ) insert into planning.job_order(scope_id,production_order_operation_id,quantity)
         select $1,id,3 from ops where not is_locked`,
        [plant, order],
      );
      return rows[0]?.id;
    });
    const { authorization } = await signIn(app.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['planning.productionOrder:read'] },
    ]);
    const reader = gqlClient(await app.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': String(slug) },
    });
    const fields = 'hardLockedJobOrderIds fixedJobOrderIds softLocked';
    const result = await reader.send(`{
      planningOrderLateDetails(id:"${order}") { facts { ${fields} } }
      planningProductionOrders { number lateFacts { ${fields} } }
    }`);
    expect(result.errors).toBeUndefined();
    const facts = {
      hardLockedJobOrderIds: [planned, sibling].sort(),
      fixedJobOrderIds: [sibling],
      softLocked: false,
    };
    expect(result.data).toMatchObject({
      planningOrderLateDetails: { facts },
      planningProductionOrders: expect.arrayContaining([
        { number: 'A', lateFacts: facts },
        {
          number: 'B',
          lateFacts: { hardLockedJobOrderIds: [], fixedJobOrderIds: [], softLocked: false },
        },
      ]),
    });
  });

  it('#86 keeps saved run time without a calendar and hides orders from other plants', async () => {
    const { client, order } = await fixture();
    const other = await fixture();
    const result = await client.send(`{
      planningOrderLateDetails(id:"${order}") { operations { plannedRunS waitWorkingS } }
      hidden:planningOrderLateDetails(id:"${other.order}") { operations { plannedRunS } }
    }`);
    expect(result.data).toMatchObject({
      planningOrderLateDetails: { operations: [{ plannedRunS: 240, waitWorkingS: null }] },
      hidden: null,
    });
  });

  it('#86 refuses oversized detail before loading calendars or confirmed conflicts', async () => {
    const { client, context, plant, order } = await fixture();
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.job_order(scope_id,production_order_operation_id,quantity)
       select $1,id,1 from planning.production_order_operation cross join generate_series(1,100)
       where production_order_id=$2`,
        [plant, order],
      ),
    );
    const { result, statements } = await statementsDuring(app.app, () =>
      client.send(`{
      planningOrderLateDetails(id:"${order}"){facts{confirmedConflictKinds} operations{waitWorkingS}}
    }`),
    );
    expect(result.errors?.[0]?.extensions?.errorCode).toBe('planning.job_order_limit');
    expect(
      statements.some((s) => s.includes('schedule_commit') || s.includes('calendar_shift')),
    ).toBe(false);
    const orders = await client.send<{
      planningProductionOrders: { id: string; number: string }[];
    }>('{planningProductionOrders{id number}}');
    const valid = orders.data?.planningProductionOrders.find((row) => row.number === 'B');
    if (!valid) throw new Error('Missing second order');
    for (const bad of [order, 'invalid-id']) {
      const mixed = await client.send(`{
        refused:planningOrderLateDetails(id:"${bad}"){operations{sequence}}
        allowed:planningOrderLateDetails(id:"${valid.id}"){operations{sequence plannedRunS}}
      }`);
      expect(mixed.errors).toHaveLength(1);
      expect(mixed.data).toEqual({
        refused: null,
        allowed: { operations: [{ sequence: 1, plannedRunS: 240 }] },
      });
    }
  });

  it('reports the saved run and confirmed conflicts without attributing another order’s conflict', async () => {
    const { client, context, plant } = await fixture();
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.schedule_commit
      (scope_id,actor_id,revision,source,job_order_ids,conflicts,reason)
      select $1,uuidv7(),1,'draft',array_agg(id),
        jsonb_agg(jsonb_build_object('jobOrderId',id,'kind',case display_number when 'A' then 'FROZEN' else 'OVERLAP' end)),
        'Confirmed at save' from planning.job_order_detail where scope_id=$1 and equipment_id is not null`,
        [plant],
      ),
    );
    expect(
      await client.send(`{planningProductionOrders { number lateFacts{
      confirmedConflictKinds operationTimes{sequence plannedRunS} fixedJobOrderIds softLocked
    }}}`),
    ).toMatchObject({
      data: {
        planningProductionOrders: [
          {
            number: 'A',
            lateFacts: {
              confirmedConflictKinds: ['FROZEN'],
              operationTimes: [{ sequence: 1, plannedRunS: 240 }],
              fixedJobOrderIds: [],
              softLocked: false,
            },
          },
          { number: 'B', lateFacts: { confirmedConflictKinds: ['OVERLAP'] } },
          { number: 'C', lateFacts: { operationTimes: [{ sequence: 1, plannedRunS: null }] } },
          { number: 'D', lateFacts: { operationTimes: [] } },
        ],
      },
    });
  });

  it('#1110 compares active and expired reservations with the same plant clock instant', async () => {
    const { client, context, plant } = await fixture();
    const userId = randomUUID();
    await db.command({ ...context, userId }, (tx) =>
      tx.query(
        `with d as (
          insert into planning.draft(scope_id,owner_user_id) values ($1,$2) returning id,owner_user_id
        ), clock as (select core.clock_now() as t)
        insert into planning.soft_lock(scope_id,production_order_id,draft_id,holder_user_id,taken_at,expires_at)
        select $1,po.id,d.id,d.owner_user_id,t-interval '10 minutes',
          case po.number when 'A' then t+interval '5 minutes' else t-interval '5 minutes' end
        from planning.production_order po cross join d cross join clock
        where po.scope_id=$1 and po.number in ('A','B')`,
        [plant, userId],
      ),
    );
    expect(
      await client.send('{planningProductionOrders{number lateFacts{softLocked}}}'),
    ).toMatchObject({
      data: {
        planningProductionOrders: [
          { number: 'A', lateFacts: { softLocked: true } },
          { number: 'B', lateFacts: { softLocked: false } },
          { number: 'C', lateFacts: { softLocked: false } },
          { number: 'D', lateFacts: { softLocked: false } },
        ],
      },
    });
  });

  it('uses the plant day and never infers slack for undated, unplaced or historical orders', async () => {
    const { client } = await fixture();
    const deadlineAt = '2030-01-06T23:00:00.000Z';
    const plannedEndAt = '2030-01-07T08:08:00.000Z';
    const unknown = { late: null, delayS: null, slackS: null };
    expect(await client.send(facts)).toMatchObject({
      data: {
        planningProductionOrders: [
          {
            number: 'A',
            lateFacts: {
              deadlineRule: 'startOfDay',
              deadlineAt,
              plannedEndAt,
              late: true,
              delayS: 32880,
              slackS: -32880,
              asOf: expect.any(String),
              forwardFallback: false,
            },
          },
          { number: 'B', lateFacts: { ...unknown, deadlineAt: null, plannedEndAt } },
          { number: 'C', lateFacts: { ...unknown, deadlineAt, plannedEndAt: null } },
          {
            number: 'D',
            routingSnapshotStatus: 'missing',
            lateFacts: { ...unknown, deadlineAt, plannedEndAt: null, forwardFallback: null },
          },
        ],
      },
    });
  });
});
