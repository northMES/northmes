// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  givenCompany,
  hostFactory,
  signInAt,
  statementsDuring,
} from '@northmes/backend/testing';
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
      plant,
      order,
      context,
      machine,
    };
  }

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
