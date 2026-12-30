// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { givenArticle, givenCompany } from '@northmes/backend/testing';
import { useTestDatabase } from '@northmes/testing';
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scopedDatabase } from '../../../src/db/scoped-database.ts';
import { JobOrderService } from '../../../src/modules/planning/core/job-order.service.ts';
import type { PlanningDatabase } from '../../../src/modules/planning/infrastructure/database.ts';
import { runAs } from '../../../src/principal.ts';

type Tx = Transaction<PlanningDatabase>;

async function seed(tx: Tx, plant: string, article: string, owner: string, orders: number) {
  const steps = 5000 / orders;
  const machine = randomUUID();
  // Only one of the 5,000 assigned articles has orders. A scan per job must fail the read budget.
  if (orders === 5000) {
    await sql`with catalog as (
      insert into core.article(scope_id, company_id, scope_span, edit_scope_id, all_plants, code, name)
      select scope_id, company_id, scope_span, ${plant}, false, 'B'||n, 'Bracket'
      from core.article cross join generate_series(1,4999) n where id=${article}
      returning id, scope_id
    ) insert into core.article_plant(article_id, plant_id, scope_id, edit_scope_id)
      select id, ${plant}, scope_id, ${plant} from catalog`.execute(tx);
  }
  await sql`update core.plant set time_zone='UTC',production_day_start='06:00' where id=${plant}`.execute(
    tx,
  );
  await sql`with grp as (
    insert into core.equipment_group(company_id,scope_id,scope_span,code,name,color,color_from)
    select company_id,id,span,'G','Saws','palette-1','set' from core.scope where id=${plant}
    returning id,scope_id,scope_span,company_id
  ) insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id)
    select ${machine},company_id,scope_id,scope_span,'S','Saw',id from grp`.execute(tx);
  // Consecutive one-minute jobs. Every order is due at midnight on the same day.
  await sql`with orders as (
    insert into planning.production_order(scope_id,article_id,number,status,quantity,deadline_date)
    select ${plant},${article},lpad(n::text,4,'0'),'released',1,'2030-01-07'
    from generate_series(1,${orders}::int) n returning id,number,scope_id
  ), ops as (
    insert into planning.production_order_operation(scope_id,production_order_id,sequence,display_number,
      name,source_operation_id,source_operation_version,quantity,cycle_time_s,cycle_time_entry_value,
      cycle_time_entry_unit,retool_time_s,fixed_time_s,lead_time_s,pieces_per_cycle,cycles_per_piece,
      send_ahead_quantity)
    select scope_id,id,s,number||'.'||s,'Saw',uuidv7(),1,1,60,60,'SECOND',0,0,0,1,1,0
    from orders cross join generate_series(1,${steps}::int) s returning id,display_number
  ), slots as (
    select id,timestamptz '2030-01-07 00:00Z' + row_number() over(order by display_number)*interval '1 minute' as finish from ops
  ) insert into planning.job_order(scope_id,production_order_operation_id,quantity,equipment_id,
    setup_start_at,run_start_at,end_at,cycle_time_s,pieces_per_cycle,cycle_time_entry_value,
    cycle_time_entry_unit,cycles_per_piece,retool_time_s,fixed_time_s,planning_factor,planned_run_s)
    select ${plant},id,1,${machine},finish-interval '1 minute',finish-interval '1 minute',finish,
      60,1,60,'SECOND',1,0,0,1,60 from slots`.execute(tx);
  // Move the last job of each of the first 100 orders past the entire saved schedule.
  const locks = await sql`with draft as (
    insert into planning.draft(scope_id,owner_user_id) values (${plant},${owner}) returning id
  ), moves as (
    insert into planning.draft_change(scope_id,owner_user_id,draft_id,job_order_id,production_order_id,
      base_version,equipment_id,planned_setup_s,planned_run_s,setup_start_at,run_start_at,end_at)
    select ${plant},${owner},d.id,j.id,j.production_order_id,j.version,j.equipment_id,0,60,
      j.setup_start_at+interval '7 days',j.run_start_at+interval '7 days',j.end_at+interval '7 days'
    from planning.job_order_detail j cross join draft d
    where j.scope_id=${plant} and j.sequence=${steps} order by j.display_number limit 100
    returning production_order_id,draft_id
  ) insert into planning.soft_lock(scope_id,production_order_id,draft_id,holder_user_id,expires_at)
    select ${plant},production_order_id,draft_id,${owner},now()+interval '1 hour' from moves returning id`.execute(
    tx,
  );
  expect(locks.rows).toHaveLength(100);
}

async function reads(tx: Tx) {
  const { rows } = await sql<{ n: string }>`select sum(seq_tup_read+idx_tup_fetch) as n
    from pg_stat_xact_user_tables where schemaname='planning'
      or (schemaname='core' and relname in ('article','article_plant'))`.execute(tx);
  return Number(rows[0]?.n);
}

describe('saved delay after a bulk release', () => {
  const db = useTestDatabase();
  let app: Kysely<PlanningDatabase>;
  const poolErrors: Error[] = [];
  beforeAll(() => {
    const pool = new Pool({ connectionString: db.appUrl });
    pool.on('error', (error) => poolErrors.push(error));
    app = new Kysely({
      dialect: new PostgresDialect({ pool }),
    });
  });
  afterAll(async () => {
    await app.destroy();
    expect(poolErrors).toEqual([]);
  });

  it.each([1250, 5000])(
    '#94 reads 5,000 jobs across %i orders without rescanning the plant per order',
    { timeout: 30_000 },
    async (orders) => {
      const {
        company,
        plants: [plant],
      } = await givenCompany(db.ownerUrl);
      if (!plant) throw new Error('Missing plant');
      const userId = randomUUID();
      const article = await givenArticle(db.ownerUrl, {
        plants: [plant],
        code: 'A',
        name: 'Plate',
      });
      const permissions = [
        'planning.productionOrder:read',
        'planning.jobOrder:lock',
        'core.article:read',
        'core.equipment:read',
      ];
      const scopes = new Map([
        [company, { id: company, parentId: null, permissions: [] }],
        [plant, { id: plant, parentId: company, permissions }],
      ]);
      await runAs(
        { userId, plantId: plant, scopes, readScopes: [company, plant], writeScopes: [plant] },
        () =>
          scopedDatabase(app).transaction(async (tx) => {
            // Keep the bulk insert and page in one transaction so autoanalyze cannot mask a bad plan.
            await seed(tx, plant, article, userId, orders);
            const service = new JobOrderService({ transaction: (fn) => fn(tx) });
            {
              const search = 'pLaT';
              const filter = { withMyDraft: true };
              const before = await reads(tx);
              const started = performance.now();
              const page = await service.list(filter, { first: 25, search });
              const total = await page.count();
              const facets = await service.facets(
                ['equipment', 'article', 'status'].map((field) => ({ field, filter, search })),
              );
              const elapsed = Math.round(performance.now() - started);
              const visits = (await reads(tx)) - before;
              console.log(
                `${orders} orders, article search, page, total and three facets: ${elapsed} ms, ${visits} planning and article row visits`,
              );
              expect(total).toBe(5000);
              expect(page.edges).toHaveLength(25);
              expect(page.edges[0]?.node.displayNumber).toBe(orders === 5000 ? '0101.1' : '0001.1');
              expect(facets).toMatchObject([
                [{ count: 5000 }],
                [{ value: article, count: 5000 }],
                [{ value: 'planned', count: 5000 }],
              ]);
              expect(visits).toBeGreaterThanOrEqual(5000);
              expect(visits).toBeLessThan(250_000);
            }
            const start = performance.now();
            const initial = await reads(tx);
            const counts = await service.facets(
              ['equipment', 'article', 'status'].map((field) => ({
                field,
                filter: { withMyDraft: true, late: true },
              })),
            );
            expect(counts).toMatchObject([[{ count: 5000 }], [{ count: 5000 }], [{ count: 5000 }]]);
            const visitsForMenus = (await reads(tx)) - initial;
            console.log(
              `${orders} orders, three late facets, 100 draft moves: ${Math.round(performance.now() - start)} ms, ${visitsForMenus} row visits`,
            );
            expect(visitsForMenus).toBeLessThan(250_000);
            const steps = 5000 / orders;
            for (const withMyDraft of [true, false]) {
              const before = await reads(tx);
              const page = await service.list(
                { status: null, withMyDraft },
                { first: 25, orderBy: [{ field: 'DELAY' }] },
              );
              const count = await page.count();
              const visits = (await reads(tx)) - before;
              expect(count).toBe(5000);
              expect(page.edges).toHaveLength(25);
              expect(page.edges[steps - 1]?.node).toMatchObject({
                displayNumber: `0001.${steps}`,
                draftStatus: withMyDraft ? 'OK' : null,
                endAt: new Date(`2030-01-${withMyDraft ? '14' : '07'}T00:0${steps}:00Z`),
                savedOrder: { savedFacts: { delayS: steps * 60 } },
              });
              // Count actual rows read by the service, including its page and count.
              // Allow 50 per job, with a lower bound to catch disabled statistics.
              expect(visits).toBeGreaterThanOrEqual(5000);
              expect(visits).toBeLessThan(250_000);
              if (withMyDraft) {
                const next = await service.list(
                  { status: null, withMyDraft },
                  { first: 1, after: page.pageInfo.endCursor, orderBy: [{ field: 'DELAY' }] },
                );
                expect(next.edges[0]?.node.displayNumber).toBe(
                  orders === 1250 ? '0007.2' : '0026.1',
                );
              }
            }
          }),
      );
    },
  );
});
