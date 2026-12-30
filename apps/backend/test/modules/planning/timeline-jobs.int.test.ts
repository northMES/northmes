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
import { g1Expected, g1PlanContext } from '@northmes/planning-domain';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

describe('E07-S09 timeline job details', () => {
  const db = useTestDatabase();
  let app: TestApp;
  beforeAll(async () => {
    app = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });

  async function fixture() {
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
        (select id from planning.production_order_operation where scope_id=$2 and display_number in ('A','B'))`,
        [machine, plant],
      );
    });
    const headers = await signInAt(app.app, db.ownerUrl, plant);
    return {
      client: gqlClient(await app.app.getUrl(), { headers }),
      slug,
      plant,
      order,
      context,
      machine,
    };
  }

  const workload = `query($plant:ID,$ids:[ID!],$from:DateTime!="2030-01-07T05:00:00Z",$to:DateTime!,$bucket:String!="productionDay"){
    planningWorkload(plantId:$plant,from:$from,to:$to,bucket:$bucket,equipmentIds:$ids){
      equipmentId equipment label from to availableS loadedS setupS runS freeS utilizationPermille overloadS
    }
  }`;
  const week = { to: '2030-01-14T05:00:00Z' };
  const workloadClock = `{ planningWorkloadClock { timeZone productionDayStart } }`;

  it('GT5 checks each workload permission and refuses another plant or an oversized range', async () => {
    const { client, plant, slug } = await fixture();
    const reads = ['planning.productionOrder:read', 'core.calendar:read', 'core.equipment:read'];
    for (const missing of reads) {
      const { authorization } = await signIn(app.app, db.ownerUrl, [
        { scopeId: plant, permissions: reads.filter((key) => key !== missing) },
      ]);
      const reader = gqlClient(await app.app.getUrl(), {
        headers: { authorization, 'x-northmes-plant': String(slug) },
      });
      expect((await reader.send(workload, week)).errors?.[0]?.extensions?.errorCode).toBe(
        'core.forbidden',
      );
      expect((await reader.send(workloadClock)).errors?.[0]?.extensions?.errorCode).toBe(
        'core.forbidden',
      );
    }
    expect(
      (await client.send(workload, { ...week, plant: randomUUID() })).errors?.[0]?.extensions?.code,
    ).toBe('FORBIDDEN');
    for (const args of [
      { to: '2031-01-01T00:00:00Z' },
      { to: '2030-01-07T05:00:00Z' },
      { ...week, ids: ['bad'] },
      { ...week, bucket: 'day' },
    ])
      expect((await client.send(workload, args)).errors?.[0]?.extensions?.code).toBe(
        'BAD_USER_INPUT',
      );
  });

  it('GT5 accepts the request plant in uppercase and matches G1 including idle capacity', async () => {
    const { client, context, plant, machine } = await fixture();
    const plan = g1PlanContext();
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
        insert into core.calendar(scope_id,name,is_default) values ($1,'A1',true) returning id
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select $1,id,'2026-11-02',1,'anchored' from c returning id
      ), s as (
        insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select $1,id,0,n,n,'06:00','15:00' from v,generate_series(1,5) n returning id,version_id
      ) insert into core.calendar_break(scope_id,version_id,shift_id,position,start_time,end_time)
        select $1,version_id,id,n,a,b from s cross join
        (values(1,time '08:30',time '08:45'),(2,time '11:00',time '11:30')) pauses(n,a,b)`,
        [plant],
      );
      for (const code of Object.keys(plan.availability)) {
        await tx.query(
          `insert into core.equipment(company_id,scope_id,scope_span,code,name,equipment_group_id)
          select company_id,scope_id,scope_span,$2,$2,equipment_group_id from core.equipment where id=$1`,
          [machine, code],
        );
      }
      for (const row of plan.orders.flatMap((order) => order.jobOrders)) {
        const span = row.placement;
        if (!span) continue;
        await tx.query(
          `insert into planning.job_order(
          scope_id,production_order_operation_id,quantity,equipment_id,setup_start_at,run_start_at,end_at,
          cycle_time_entry_value,cycle_time_entry_unit,cycle_time_s,pieces_per_cycle,cycles_per_piece,retool_time_s,fixed_time_s,planning_factor,planned_run_s)
          select $1,op.id,1,m.id,$3,$4,$5,1,'SECOND',1,1,1,$6,0,1,$7
          from planning.production_order_operation op join core.equipment m on m.scope_id=op.scope_id
          where op.scope_id=$1 and op.display_number='A' and m.code=$2`,
          [
            plant,
            row.equipment,
            new Date(span.setupStartMs),
            new Date(span.runStartMs),
            new Date(span.endMs),
            row.plannedSetupS,
            row.plannedRunS,
          ],
        );
      }
    });
    const args = { plant, from: '2026-11-02T05:00:00Z', to: '2026-11-09T05:00:00Z' };
    const result = await client.send<{ planningWorkload: { equipment: string; label: string }[] }>(
      workload,
      { ...args, plant: plant.toUpperCase() },
    );
    expect(result.errors).toBeUndefined();
    const rows = result.data?.planningWorkload ?? [];
    expect(rows).toHaveLength(28);
    for (const { productionDay, items: _, ...expected } of g1Expected.GT5_workload_week45)
      expect(
        rows.find((r) => r.equipment === expected.equipment && r.label === productionDay),
      ).toMatchObject(expected);
    expect(rows[3]).toMatchObject({
      equipmentId: machine,
      freeS: 29700,
      loadedS: 0,
      from: '2026-11-02T05:00:00.000Z',
      to: '2026-11-03T05:00:00.000Z',
    });
    expect(rows.at(-1)).toMatchObject({ availableS: 0, utilizationPermille: null });
    for (const ids of [[], [randomUUID()]])
      expect(await client.send(workload, { ...args, ids })).toMatchObject({
        data: { planningWorkload: [] },
      });
  });

  async function nightShift() {
    const { client, context, plant, machine } = await fixture();
    const dayMachine = randomUUID();
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
        insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true),($1,'Night',false) returning id,is_default
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select $1,id,'2030-01-07',1,'anchored' from c returning id,calendar_id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select $1,v.id,0,1,1,case when c.is_default then time '12:00' else time '22:00' end,
          case when c.is_default then time '17:00' else time '05:00' end
        from v join c on v.calendar_id=c.id`,
        [plant],
      );
      await tx.query(
        `update core.equipment set calendar_id=(select id from core.calendar where scope_id=$1 and name='Night') where id=$2`,
        [plant, machine],
      );
      await tx.query(
        `insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id)
        select $2,company_id,scope_id,scope_span,'D','Day',equipment_group_id from core.equipment where id=$1`,
        [machine, dayMachine],
      );
      await tx.query(
        `update planning.job_order set setup_start_at='2030-01-08T01:00Z',
        run_start_at='2030-01-08T01:04Z', end_at='2030-01-08T01:08Z'
        where production_order_operation_id in
        (select id from planning.production_order_operation where scope_id=$1 and display_number='B')`,
        [plant],
      );
    });
    return { client, context, plant, dayMachine, machine };
  }

  it('GT5 reads only the request plant clock and returns null without a default calendar', async () => {
    const { client } = await nightShift();
    const other = await fixture();
    await db.command(other.context, (tx) =>
      tx.query(`insert into core.calendar(scope_id,name,is_default) values ($1,'Night',false)`, [
        other.plant,
      ]),
    );
    const { result, statements } = await statementsDuring(app.app, () =>
      client.send(workloadClock),
    );
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      planningWorkloadClock: { timeZone: 'Europe/Stockholm', productionDayStart: '06:00' },
    });
    expect(statements.filter((sql) => sql.includes('."calendar"'))).toHaveLength(1);
    expect(statements.join(' ')).not.toMatch(/calendar_(version|shift|break|deviation)/i);
    const empty = await other.client.send(workloadClock);
    expect(empty.errors).toBeUndefined();
    expect(empty.data).toEqual({ planningWorkloadClock: null });
  });

  it.each(['Night', 'Default'])('GT5 skips the oversized %s calendar when unused', async (name) => {
    const { client, context, plant, dayMachine, machine } = await nightShift();
    await db.command(context, (tx) =>
      tx.query(
        `with versions as (
          insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
          select $1,id,date '2030-01-07'+7*n,20,'anchored'
          from core.calendar cross join generate_series(1,100) n
          where scope_id=$1 and name=$2 returning id
        ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
          select $1,id,w,d,d,'22:00','05:00'
          from versions cross join generate_series(0,19) w cross join generate_series(1,5) d`,
        [plant, name],
      ),
    );
    expect((await client.send(workload, week)).errors?.[0]?.extensions?.errorCode).toBe(
      'planning.workload_limit',
    );
    const equipmentId = name === 'Night' ? dayMachine : machine;
    const availableS = name === 'Night' ? 18000 : 25200;
    expect(
      await client.send(workload, { ids: [equipmentId], to: '2030-01-08T05:00:00Z' }),
    ).toMatchObject({ data: { planningWorkload: [{ equipmentId, availableS }] } });
  });

  it('GT5 uses the plant default alongside an assigned night calendar', async () => {
    const { client, dayMachine, machine } = await nightShift();
    const result = await client.send(workload, {
      ids: [machine, dayMachine],
      to: '2030-01-08T05:00:00Z',
    });
    expect(result.data).toMatchObject({
      planningWorkload: expect.arrayContaining([
        expect.objectContaining({ equipmentId: dayMachine, availableS: 18000 }),
        expect.objectContaining({ equipmentId: machine, availableS: 25200 }),
      ]),
    });
  });

  it('GT5 groups shifts by machine calendar and keeps the previous evening’s night shift', async () => {
    const { client } = await nightShift();
    expect(
      await client.send(workload, {
        bucket: 'shift',
        from: '2030-01-08T00:00:00Z',
        to: '2030-01-08T05:00:00Z',
      }),
    ).toMatchObject({
      data: {
        planningWorkload: [
          {
            equipment: 'S',
            label: '2030-01-07 22:00 to 05:00',
            availableS: 14400,
            loadedS: 480,
            overloadS: 0,
          },
        ],
      },
    });
  });

  it('GT5 retains overload for a wholly closed placement even without a shift in the range', async () => {
    const { client } = await nightShift();
    expect(
      await client.send(workload, { bucket: 'shift', to: '2030-01-07T10:00:00Z' }),
    ).toMatchObject({
      data: {
        planningWorkload: [
          {
            equipment: 'S',
            label: '2030-01-07 06:00 to 11:00 closed',
            availableS: 0,
            loadedS: 0,
            overloadS: 480,
          },
        ],
      },
    });
  });

  it('GT5 keeps machine overtime separate, shares plant overtime and labels closed overload', async () => {
    const { client, context, plant, machine } = await fixture();
    const other = randomUUID();
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
          insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true) returning id
        ), v as (
          insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
          select $1,id,'2030-01-07',1,'anchored' from c returning id
        ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
          select $1,id,0,2,1,'09:00','17:00' from v`,
        [plant],
      );
      await tx.query(
        `insert into core.equipment(id,company_id,scope_id,scope_span,code,name,equipment_group_id)
        select $2,company_id,scope_id,scope_span,'D','Drill',equipment_group_id from core.equipment where id=$1`,
        [machine, other],
      );
      await tx.query(
        `with d as (
          insert into core.calendar_deviation(scope_id,kind,starts_local,ends_local,applies_to_all,reason)
          values ($1,'overtime','2030-01-07 09:00','2030-01-07 10:00',false,'Drill'),
                 ($1,'overtime','2030-01-07 16:00','2030-01-07 18:00',false,'Saw'),
                 ($1,'overtime','2030-01-07 17:00','2030-01-07 20:00',false,'Drill'),
                 ($1,'overtime','2030-01-07 21:00','2030-01-07 22:00',true,'Plant')
          returning id,reason,applies_to_all
        ) insert into core.calendar_deviation_equipment(scope_id,deviation_id,equipment_id)
          select $1,id,case when reason='Saw' then $2::uuid else $3::uuid end from d where not applies_to_all`,
        [plant, machine, other],
      );
    });
    const result = await client.send<{ planningWorkload: { equipmentId: string }[] }>(workload, {
      bucket: 'shift',
      to: '2030-01-08T05:00:00Z',
    });
    expect(result.errors).toBeUndefined();
    const rows = result.data?.planningWorkload ?? [];
    const shared = { label: '2030-01-07 21:00 to 22:00 overtime', availableS: 3600 };
    expect(rows.filter((row) => row.equipmentId === machine)).toMatchObject([
      { label: '2030-01-07 06:00 to 16:00 closed', availableS: 0, overloadS: 960 },
      { label: '2030-01-07 16:00 to 18:00 overtime', availableS: 7200 },
      shared,
    ]);
    expect(rows.filter((row) => row.equipmentId === other)).toMatchObject([
      { label: '2030-01-07 09:00 to 10:00 overtime', availableS: 3600 },
      { label: '2030-01-07 17:00 to 20:00 overtime', availableS: 10_800 },
      shared,
    ]);
  });

  it('GT5 counts only the run remaining in a clipped machine overtime shift', async () => {
    const { client, context, plant, machine } = await fixture();
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
          insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true) returning id
        ), v as (
          insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
          select $1,id,'2030-01-07',1,'anchored' from c returning id
        ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
          select $1,id,0,1,1,'12:00','16:00' from v`,
        [plant],
      );
      await tx.query(
        `with d as (
          insert into core.calendar_deviation(scope_id,kind,starts_local,ends_local,applies_to_all,reason)
          values ($1,'overtime','2030-01-07 09:00','2030-01-07 09:08',false,'Emergency order') returning id
        ) insert into core.calendar_deviation_equipment(scope_id,deviation_id,equipment_id)
          select $1,id,$2 from d`,
        [plant, machine],
      );
    });
    for (const bucket of ['shift', 'productionDay', 'isoWeek', 'month']) {
      expect(
        await client.send(workload, {
          bucket,
          ids: [machine],
          from: '2030-01-07T08:05:00Z',
          to: '2030-01-07T08:07:00Z',
        }),
      ).toMatchObject({
        data: {
          planningWorkload: [
            {
              equipmentId: machine,
              availableS: 120,
              loadedS: 240,
              setupS: 0,
              runS: 240,
              freeS: 0,
              utilizationPermille: 2000,
              overloadS: 120,
            },
          ],
        },
      });
    }
  });

  it('GT5 refuses a partial plant and uses the selected machine calendar when narrowed', async () => {
    const { client, context, plant, machine } = await fixture();
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
        insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true),($1,'Short',false) returning id,is_default
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select $1,id,'2030-01-07',1,'anchored' from c returning id,calendar_id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select $1,v.id,0,1,1,'09:00',case when c.is_default then time '17:00' else time '10:00' end
        from v join c on v.calendar_id=c.id`,
        [plant],
      );
      await tx.query(
        `update core.equipment set calendar_id=(select id from core.calendar where scope_id=$1 and name='Short') where id=$2`,
        [plant, machine],
      );
      await tx.query(
        `insert into core.equipment(company_id,scope_id,scope_span,code,name,equipment_group_id)
        select company_id,scope_id,scope_span,'M'||n,'Machine '||n,equipment_group_id
        from core.equipment, generate_series(1,500) n where id=$1`,
        [machine],
      );
    });
    expect((await client.send(workload, week)).errors?.[0]?.extensions?.errorCode).toBe(
      'planning.workload_limit',
    );
    expect(
      await client.send(workload, { ids: [machine], to: '2030-01-08T05:00:00Z' }),
    ).toMatchObject({
      data: {
        planningWorkload: [{ equipmentId: machine, availableS: 3600, loadedS: 960, freeS: 2640 }],
      },
    });
  });

  it('GT5 historical machine deviations do not consume the shared calendar expansion budget', async () => {
    const { context, plant, client, machine } = await fixture();
    await db.command(context, async (tx) => {
      await tx.query(
        `with c as (
        insert into core.calendar(scope_id,name,is_default) values ($1,'Default',true) returning id
      ), v as (
        insert into core.calendar_version(scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
        select $1,id,'2030-01-07',1,'anchored' from c returning id
      ) insert into core.calendar_shift(scope_id,version_id,week_index,iso_weekday,position,start_time,end_time)
        select $1,id,0,1,1,'09:00','17:00' from v`,
        [plant],
      );
      await tx.query(
        `insert into core.equipment(company_id,scope_id,scope_span,code,name,equipment_group_id)
        select company_id,scope_id,scope_span,'M'||n,'Machine '||n,equipment_group_id
        from core.equipment, generate_series(1,120) n where id=$1`,
        [machine],
      );
      await tx.query(
        `with d as (
        insert into core.calendar_deviation(scope_id,kind,starts_local,ends_local,applies_to_all,reason)
        select $1,'nonWorking','2029-01-01 09:00','2029-01-01 10:00',false,code from core.equipment where scope_id=$1 returning id,reason
      ) insert into core.calendar_deviation_equipment(scope_id,deviation_id,equipment_id)
        select $1,d.id,m.id from d join core.equipment m on m.code=d.reason where m.scope_id=$1`,
        [plant],
      );
    });
    const result = await client.send<{ planningWorkload: unknown[] }>(workload, {
      bucket: 'month',
      to: '2030-04-07T05:00:00Z',
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.planningWorkload).toHaveLength(484);
  });

  it('limits board results to selected machines and excludes jobs touching either boundary', async () => {
    const { client, machine } = await fixture();
    const read = (from: string, to: string, equipmentIds: string[]) =>
      client.send<{ planningBoard: { equipmentId: string }[] }>(
        `query($from:DateTime!,$to:DateTime!,$equipmentIds:[ID!]){
        planningBoard(from:$from,to:$to,equipmentIds:$equipmentIds){equipmentId}
      }`,
        { from: `2030-01-07T${from}:00Z`, to: `2030-01-07T${to}:00Z`, equipmentIds },
      );
    expect((await read('08:00', '08:08', [machine])).data?.planningBoard).toEqual([
      { equipmentId: machine },
      { equipmentId: machine },
    ]);
    for (const ids of [[], [randomUUID()]])
      expect((await read('08:00', '08:08', ids)).data?.planningBoard).toEqual([]);
    expect((await read('07:59', '08:00', [machine])).data?.planningBoard).toEqual([]);
    expect((await read('08:08', '08:09', [machine])).data?.planningBoard).toEqual([]);
  });

  it('ADR0089 reads order spans before any chunks and leaves unplaced orders without a span', async () => {
    const { client, context, plant } = await fixture();
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.job_order(
        scope_id,production_order_operation_id,quantity,equipment_id,setup_start_at,run_start_at,end_at,
        cycle_time_entry_value,cycle_time_entry_unit,cycle_time_s,pieces_per_cycle,cycles_per_piece,retool_time_s,fixed_time_s,planning_factor,planned_run_s)
       select j.scope_id,j.production_order_operation_id,1,j.equipment_id,
         j.setup_start_at+interval '1 day',j.run_start_at+interval '1 day',j.end_at+interval '1 day',
         j.cycle_time_entry_value,j.cycle_time_entry_unit,j.cycle_time_s,j.pieces_per_cycle,j.cycles_per_piece,j.retool_time_s,j.fixed_time_s,j.planning_factor,j.planned_run_s
       from planning.job_order j join planning.production_order_operation op on op.id=j.production_order_operation_id
       where j.scope_id=$1 and op.display_number='A'`,
        [plant],
      ),
    );
    expect(
      await client.send(
        `{planningGanttRows(first:4){edges{node{order{number} span{setupStartAt endAt}}}}}`,
      ),
    ).toMatchObject({
      data: {
        planningGanttRows: {
          edges: [
            {
              node: {
                order: { number: 'A' },
                span: {
                  setupStartAt: '2030-01-07T08:00:00.000Z',
                  endAt: '2030-01-08T08:08:00.000Z',
                },
              },
            },
            {
              node: {
                order: { number: 'B' },
                span: {
                  setupStartAt: '2030-01-07T08:00:00.000Z',
                  endAt: '2030-01-07T08:08:00.000Z',
                },
              },
            },
            { node: { order: { number: 'C' }, span: null } },
            { node: { order: { number: 'D' }, span: null } },
          ],
        },
      },
    });
  });

  it('#1102 batches the release snapshots and machine eligibility across the order page', async () => {
    const { client } = await fixture();
    const { result, statements } = await statementsDuring(app.app, () =>
      client.send(`{planningGanttRows(first:4){edges{node{jobs(first:4){
        operation{quantity version isLocked} eligibleEquipmentIds plannedRunS frozenRates{cycleSeconds}
      }}}}}`),
    );
    const placed = {
      node: {
        jobs: [
          {
            operation: { quantity: '3.000000', version: 1, isLocked: false },
            eligibleEquipmentIds: [],
            plannedRunS: 240,
            frozenRates: { cycleSeconds: 60 },
          },
        ],
      },
    };
    expect(result).toMatchObject({
      data: {
        planningGanttRows: {
          edges: [
            placed,
            placed,
            { node: { jobs: [{ plannedRunS: null, frozenRates: null }] } },
            { node: { jobs: [] } },
          ],
        },
      },
    });
    for (const table of [
      'job_order_detail',
      'production_order_operation',
      'active_operation_equipment',
    ]) {
      expect(
        statements.filter((statement) => statement.includes(`."${table}"`)),
        table,
      ).toHaveLength(1);
    }
  });

  it('reads 5,000 overlapping placements with batched operations and refuses the next one', async () => {
    const { client, context, plant } = await fixture();
    await db.command(context, (tx) =>
      tx.query(
        `insert into planning.job_order(
      scope_id,production_order_operation_id,quantity,equipment_id,setup_start_at,run_start_at,end_at,
      cycle_time_entry_value,cycle_time_entry_unit,cycle_time_s,pieces_per_cycle,cycles_per_piece,retool_time_s,fixed_time_s,planning_factor,planned_run_s)
      select j.scope_id,j.production_order_operation_id,1,j.equipment_id,
        j.setup_start_at,j.run_start_at,j.end_at+case when n=4999 then interval '2 minutes' else interval '0' end,
        j.cycle_time_entry_value,j.cycle_time_entry_unit,j.cycle_time_s,j.pieces_per_cycle,j.cycles_per_piece,j.retool_time_s,j.fixed_time_s,j.planning_factor,j.planned_run_s
      from planning.job_order j join planning.production_order_operation op on op.id=j.production_order_operation_id
      cross join generate_series(1,4999) n where j.scope_id=$1 and op.display_number='A'`,
        [plant],
      ),
    );
    const board = `query($from:DateTime!){planningBoard(from:$from,to:"2030-01-07T08:11:00Z"){id operation{id} plannedRunS}}`;
    const read = (minute: number) =>
      client.send<{ planningBoard: { id: string }[] }>(board, {
        from: `2030-01-07T08:0${minute}:00Z`,
      });
    expect((await read(7)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'planning.board.range_too_large',
    });
    expect((await read(8)).data?.planningBoard).toHaveLength(1);
    await db.command(context, (tx) =>
      tx.query(
        `update planning.job_order set setup_start_at='2030-01-07T08:11Z',
      run_start_at='2030-01-07T08:11Z',end_at='2030-01-07T08:15Z' where scope_id=$1 and end_at='2030-01-07T08:10Z'`,
        [plant],
      ),
    );
    const result = await read(7);
    expect(result.errors).toBeUndefined();
    expect(new Set(result.data?.planningBoard.map((job) => job.id)).size).toBe(5000);
  });

  it('reads the frozen rates instead of release values even without a current routing', async () => {
    const { client } = await fixture();
    const fields = `cycleTime plannedSetupS plannedRunS frozenRates {
      cycleTimeEntryValue cycleTimeEntryUnit
      cycleTimeEntry { value unit } cycleSeconds piecesPerCycle cyclesPerPiece retoolSeconds fixedSeconds planningFactor idealSecondsPerPiece
    }`;
    const placed = {
      cycleTime: 90,
      plannedSetupS: 240,
      plannedRunS: 240,
      frozenRates: {
        cycleTimeEntryValue: 60,
        cycleTimeEntryUnit: 'PIECES_PER_HOUR',
        cycleTimeEntry: { value: 60, unit: 'PIECES_PER_HOUR' },
        cycleSeconds: 60,
        piecesPerCycle: '2.000000',
        cyclesPerPiece: '1.000000',
        retoolSeconds: 180,
        fixedSeconds: 60,
        planningFactor: 0.5,
        idealSecondsPerPiece: 30,
      },
    };
    expect(
      await client.send(`{
      planningBoard(first:10,from:"2030-01-07T00:00:00Z",to:"2030-01-08T00:00:00Z"){${fields}}
      planningUnplacedJobOrders(first:10){edges{node{${fields}}}}
    }`),
    ).toMatchObject({
      data: {
        planningBoard: [placed, placed],
        planningUnplacedJobOrders: {
          edges: [
            {
              node: {
                cycleTime: 90,
                plannedSetupS: null,
                plannedRunS: null,
                frozenRates: null,
              },
            },
          ],
        },
      },
    });
  });
});
