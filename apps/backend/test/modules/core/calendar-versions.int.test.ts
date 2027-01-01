// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenCompany,
  hostFactory,
  queryAsCore,
  signIn,
  signInAt,
} from '@northmes/backend/testing';
import { calendarChanged } from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  availability,
  CalendarService,
  calendarForPlanning,
} from '../../../src/modules/core/public-api.ts';
import { runAs } from '../../../src/principal.ts';

const create = `mutation($input: CoreCreateCalendarVersionInput!) {
  coreCreateCalendarVersion(input: $input) { id calendarId effectiveFrom cycleAnchor version frozen }
}`;
const update = `mutation($input: CoreUpdateCalendarVersionInput!) {
  coreUpdateCalendarVersion(input: $input) { id version weeksJson }
}`;
const assign = `mutation($input: CoreSetEquipmentCalendarInput!) {
  coreSetEquipmentCalendar(input:$input) { id calendarId version }
}`;
const query = `{ coreCalendars { name isDefault timeZone productionDayStart versions { id weeksJson weekRule frozen } } }`;
const shift = {
  isoWeekday: 6,
  start: '22:00',
  end: '06:00',
  breaks: [{ start: '23:50', end: '00:10' }],
};
const pattern = {
  effectiveFrom: '2026-10-25',
  confirmed: true,
  weeksJson: JSON.stringify([[shift], []]),
};
const setup = {
  ...pattern,
  timeZone: 'Europe/Stockholm',
  productionDayStart: '06:00',
  calendarName: 'Mill',
};

describe('E06-S09 calendar versions', () => {
  const db = useTestDatabase();
  let testApp: TestApp;
  beforeAll(async () => {
    testApp = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await testApp.app.listen(0, '127.0.0.1');
    await queryAsCore(
      db.ownerUrl,
      `create or replace function core.clock_now() returns timestamptz language sql stable
       as $$ select timestamptz '2026-10-24T22:30Z' $$`,
    );
  });
  afterAll(async () => {
    await testApp?.app.close();
  });

  async function place() {
    const { plants, slugs } = await givenCompany(db.ownerUrl, { name: 'Mill' });
    const plant = plants[0] ?? '';
    const url = await testApp.app.getUrl();
    return {
      plant,
      slug: slugs[0] ?? '',
      url,
      client: gqlClient(url, { headers: await signInAt(testApp.app, db.ownerUrl, plant) }),
    };
  }

  it('E06-S09 a calendar manager without read can create a version but cannot retrieve it on retry', async () => {
    const { plant, slug, url } = await place();
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.calendar:manage'] },
    ]);
    const writer = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
    const input = { ...setup, id: randomUUID() };
    const created = await writer.send(create, { input });
    expect(created.data).toMatchObject({ coreCreateCalendarVersion: { id: input.id, version: 1 } });
    const denied = await writer.send(create, { input });
    expect(denied.errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
      errorCode: 'core.forbidden',
    });
    expect(denied.data).toBeNull();
  });

  describe('E06-S10 calendar deviations', () => {
    const add = `mutation($input: CoreCreateCalendarDeviationInput!) {
      coreCreateCalendarDeviation(input:$input) { id }
    }`;
    const remove = `mutation($input: CoreDeleteCalendarDeviationInput!) {
      coreDeleteCalendarDeviation(input:$input) { id }
    }`;
    const list = `{ coreCalendarDeviations { id kind startsLocal endsLocal reason equipmentIds }
      coreCalendars { revision } }`;
    const holiday = {
      startsLocal: '2027-03-28T00:00',
      endsLocal: '2027-03-28T06:00',
      kind: 'nonWorking',
      reason: 'Easter',
      equipmentIds: [],
    };

    async function configured() {
      const site = await place();
      expect(
        (await site.client.send(create, { input: { ...setup, id: randomUUID() } })).errors,
      ).toBeUndefined();
      return site;
    }

    async function machine(
      client: ReturnType<typeof gqlClient>,
      code: string,
      flags: { isPlannable?: boolean; isOee?: boolean } = {},
    ) {
      const groupId = randomUUID();
      const id = randomUUID();
      expect(
        (
          await client.send(
            `mutation($input: CoreCreateEquipmentGroupInput!) {
        coreCreateEquipmentGroup(input:$input) { id }
      }`,
            { input: { id: groupId, name: code, code, scope: 'plant' } },
          )
        ).errors,
      ).toBeUndefined();
      expect(
        (
          await client.send(
            `mutation($input: CoreCreateEquipmentInput!) {
        coreCreateEquipment(input:$input) { id }
      }`,
            { input: { id, name: code, code, groupId, ...flags } },
          )
        ).errors,
      ).toBeUndefined();
      return id;
    }

    async function save(client: ReturnType<typeof gqlClient>, input: unknown) {
      const result = await client.send<{ coreCreateCalendarDeviation: { id: string } }>(add, {
        input,
      });
      expect(result.errors).toBeUndefined();
      const id = result.data?.coreCreateCalendarDeviation.id;
      if (!id) throw new Error('Missing deviation id');
      return id;
    }

    it('E06-S11 reads the production day start and zone from the selected plant', async () => {
      const { plant, client } = await place();
      expect(
        (
          await client.send(create, {
            input: { ...setup, id: randomUUID(), productionDayStart: '07:30' },
          })
        ).errors,
      ).toBeUndefined();
      const service = testApp.app.get(CalendarService);
      const day = (instant: string) =>
        runAs(
          {
            userId: randomUUID(),
            plantId: plant,
            readScopes: [plant],
            writeScopes: [],
            scopes: new Map([
              [plant, { id: plant, parentId: null, permissions: ['core.calendar:read'] }],
            ]),
          },
          () => service.productionDayOf(Temporal.Instant.from(instant)),
        );
      expect(await day('2027-03-28T05:29Z')).toBe('2027-03-27');
      expect(await day('2027-03-28T05:30Z')).toBe('2027-03-28');
    });

    it.each(['add', 'remove', 'assign', 'edit'])(
      'locks machines before the plant and leaves the calendar free while waiting to %s',
      async (action) => {
        const { plant, client } = await place();
        const id = randomUUID();
        const effectiveFrom = '2027-08-16';
        const calendar = await client.send<{ coreCreateCalendarVersion: { calendarId: string } }>(
          create,
          { input: { ...setup, id, effectiveFrom } },
        );
        const calendarId = calendar.data?.coreCreateCalendarVersion.calendarId;
        const machineId = await machine(client, 'M1');
        const exception = { ...holiday, equipmentIds: [machineId] };
        const deviation = action === 'remove' ? await save(client, exception) : undefined;
        function change() {
          if (action === 'remove') return client.send(remove, { input: { id: deviation } });
          if (action === 'edit')
            return client.send(update, {
              input: { ...pattern, effectiveFrom, id, expectedVersion: 1 },
            });
          if (action === 'assign')
            return client.send(
              `mutation($input: CoreSetEquipmentCalendarInput!) {
              coreSetEquipmentCalendar(input:$input) { id }
            }`,
              { input: { id: machineId, expectedVersion: 1, calendarId } },
            );
          return client.send(add, { input: exception });
        }
        const { pending, machines, calendars, versions } = await db.command(
          {
            principal: { type: 'system', id: 'fixture' },
            scopes: [plant],
            reason: 'Competing version creation',
          },
          async (tx) => {
            await tx.query('select id from core.plant where id=$1 for update', [plant]);
            const pending = change();
            const deadline = Date.now() + 3000;
            while (
              !(
                await tx.query(`select 1 from pg_stat_activity where datname=current_database()
              and pg_backend_pid()=any(pg_blocking_pids(pid))`)
              ).rowCount
            ) {
              if (Date.now() > deadline)
                throw new Error('Calendar change did not reach plant lock');
              await tx.query('select pg_stat_clear_snapshot()');
            }
            return {
              pending,
              machines: (
                await tx.query('select id from core.equipment where id=$1 for update skip locked', [
                  machineId,
                ])
              ).rowCount,
              calendars: (
                await tx.query('select id from core.calendar where id=$1 for update skip locked', [
                  calendarId,
                ])
              ).rowCount,
              versions: (
                await tx.query(
                  'select id from core.calendar_version where id=$1 for update skip locked',
                  [id],
                )
              ).rowCount,
            };
          },
        );
        expect((await pending).errors).toBeUndefined();
        expect({ machines, calendars, versions }).toEqual({
          machines: action === 'edit' ? 1 : 0,
          calendars: 1,
          versions: 1,
        });
      },
    );

    it('requires calendar read to list and manage to add or remove', async () => {
      const { client, plant, slug, url } = await configured();
      const id = await save(client, holiday);
      const { authorization } = await signIn(testApp.app, db.ownerUrl, [
        { scopeId: plant, permissions: ['core.equipment:read'] },
      ]);
      const denied = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
      for (const result of [
        await denied.send('{coreCalendarDeviations {id}}'),
        await denied.send(add, { input: holiday }),
        await denied.send(remove, { input: { id } }),
      ]) {
        expect(result.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
      }
      expect((await client.send(list)).data).toEqual({
        coreCalendarDeviations: [{ id, ...holiday }],
        coreCalendars: [{ revision: 2 }],
      });
    });

    it('isolates reads, equipment references and deletion by plant', async () => {
      const { client } = await configured();
      const other = await configured();
      const id = await save(client, holiday);
      const equipmentIds = [await machine(client, 'M1'), await machine(other.client, 'M1')];
      expect(
        (await client.send(add, { input: { ...holiday, equipmentIds } })).errors?.[0]?.extensions,
      ).toMatchObject({ code: 'NOT_FOUND' });
      expect(
        (await other.client.send(remove, { input: { id } })).errors?.[0]?.extensions,
      ).toMatchObject({ code: 'NOT_FOUND' });
      expect((await other.client.send(list)).data).toEqual({
        coreCalendarDeviations: [],
        coreCalendars: [{ revision: 1 }],
      });
      expect((await client.send(remove, { input: { id } })).data).toEqual({
        coreDeleteCalendarDeviation: { id },
      });
      expect((await client.send(list)).data).toEqual({
        coreCalendarDeviations: [],
        coreCalendars: [{ revision: 3 }],
      });
    });

    it('keeps v1 compatible with date-only starts and an unbounded end', () => {
      const data = { plantId: randomUUID(), all: true, fromLocal: '2027-03-28', toLocal: null };
      expect(calendarChanged.data.safeParse(data).success).toBe(true);
      expect(
        calendarChanged.data.safeParse({ ...data, fromLocal: holiday.startsLocal }).success,
      ).toBe(false);
      expect(calendarChanged.data.safeParse({ ...data, toLocal: holiday.endsLocal }).success).toBe(
        false,
      );
    });

    it('invalidates all dates in v1 for the affected machines or plant on creation and deletion', async () => {
      const { client, plant } = await configured();
      const equipmentIds = [await machine(client, 'M1'), await machine(client, 'M2')].sort();
      const id = await save(client, { ...holiday, equipmentIds });
      expect((await client.send(list)).data).toMatchObject({
        coreCalendarDeviations: [{ id, ...holiday, equipmentIds }],
      });
      expect((await client.send(remove, { input: { id } })).errors).toBeUndefined();
      const holidayId = await save(client, holiday);
      expect((await client.send(remove, { input: { id: holidayId } })).errors).toBeUndefined();
      const events = await db.command(
        {
          principal: { type: 'system', id: 'calendar' },
          scopes: [plant],
          reason: 'Check deviation events',
        },
        (tx) =>
          tx.query(
            `select schema_version,entity_version::int as revision,data from core.event
        where scope_id=$1 and event='core.calendar.availability_changed' and entity_version>1 order by seq`,
            [plant],
          ),
      );
      const all = { plantId: plant, all: true, fromLocal: null, toLocal: null };
      const machines = { ...all, all: false, equipmentIds };
      expect(events.rows).toEqual([
        { schema_version: 1, revision: 2, data: machines },
        { schema_version: 1, revision: 3, data: machines },
        { schema_version: 1, revision: 4, data: all },
        { schema_version: 1, revision: 5, data: all },
      ]);
    });

    it('keeps the complete list readable when a plant reaches 500 deviations', async () => {
      const { client, plant } = await configured();
      await db.command(
        {
          principal: { type: 'system', id: 'calendar' },
          scopes: [plant],
          reason: 'Fill the plant calendar',
        },
        (tx) =>
          tx.query(
            `insert into core.calendar_deviation(scope_id,kind,starts_local,ends_local,applies_to_all,reason)
          select $1,'nonWorking',day,day+interval '1 hour',true,'Service'
          from generate_series(timestamp '2027-01-01',timestamp '2027-01-01'+interval '498 days',interval '1 day') day`,
            [plant],
          ),
      );
      await save(client, holiday);
      expect((await client.send(add, { input: holiday })).errors?.[0]?.extensions).toMatchObject({
        errorCode: 'core.calendar_deviation_limit',
      });
      const answer = await client.send<{ coreCalendarDeviations: unknown[] }>(list);
      expect(answer.data?.coreCalendarDeviations).toHaveLength(500);
      const prefix = await client.send<{ coreCalendarDeviations: unknown[] }>(
        list.replace('coreCalendarDeviations', 'coreCalendarDeviations(first:25)'),
      );
      expect(prefix.data?.coreCalendarDeviations).toEqual(
        answer.data?.coreCalendarDeviations.slice(0, 25),
      );
      for (const first of [0, -1, 501]) {
        const rejected = await client.send(`{coreCalendarDeviations(first:${first}) {id}}`);
        expect(rejected.errors?.[0]?.extensions).toMatchObject({ code: 'BAD_USER_INPUT' });
      }
    });

    it('rejects invalid local minutes, reversed intervals, unknown kinds, invalid machines and blank reasons', async () => {
      const { client } = await configured();
      const duplicate = randomUUID();
      for (const invalid of [
        { startsLocal: '2027-02-29T00:00' },
        { endsLocal: '2027-03-28T06:00Z' },
        { endsLocal: holiday.startsLocal },
        { startsLocal: '2027-03-29T00:00' },
        { reason: ' ' },
        { kind: 'holiday' },
        { equipmentIds: ['invalid'] },
        { equipmentIds: [duplicate, duplicate.toUpperCase()] },
      ]) {
        expect(
          (await client.send(add, { input: { ...holiday, ...invalid } })).errors?.[0]?.extensions,
        ).toMatchObject({ code: 'BAD_USER_INPUT' });
      }
    });

    const board = `query($ids:[ID!]!, $from:String!, $to:String!) {
      coreAvailability(equipmentIds:$ids, from:$from, to:$to) {
        revision machines { equipmentId windows { from to } }
      }
    }`;
    const range = { from: '2027-03-28T00:00+01:00', to: '2027-03-28T10:00Z' };

    it('E06-S11 requires both calendar and equipment read and hides foreign machines', async () => {
      const { client, plant, slug, url } = await configured();
      const id = await machine(client, 'A');
      for (const permission of ['core.equipment:read', 'core.calendar:read']) {
        const { authorization } = await signIn(testApp.app, db.ownerUrl, [
          { scopeId: plant, permissions: [permission] },
        ]);
        const denied = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
        expect(
          (await denied.send(board, { ...range, ids: [id] })).errors?.[0]?.extensions,
        ).toMatchObject({ errorCode: 'core.forbidden' });
      }
      const foreign = await machine((await configured()).client, 'A');
      for (const hidden of [foreign, randomUUID()]) {
        expect(
          (await client.send(board, { ...range, ids: [id, hidden] })).errors?.[0]?.extensions,
        ).toMatchObject({ code: 'NOT_FOUND' });
      }
    });

    it('E06-S11 includes OEE-only board machines and hides machines off the board', async () => {
      const { client } = await configured();
      const off = await machine(client, 'OFF', { isPlannable: false });
      const oee = await machine(client, 'OEE', { isPlannable: false, isOee: true });
      expect(
        (await client.send(board, { ...range, ids: [off] })).errors?.[0]?.extensions,
      ).toMatchObject({ code: 'NOT_FOUND' });
      expect((await client.send(board, { ...range, ids: [oee] })).data).toMatchObject({
        coreAvailability: { machines: [{ equipmentId: oee }] },
      });
    });

    it('E06-S11 refuses invalid machine selections and unbounded or ambiguous ranges', async () => {
      const { client } = await configured();
      const id = await machine(client, 'A');
      for (const invalid of [
        { ids: [] },
        { ids: ['bad'] },
        { ids: [id, id.toUpperCase()] },
        { ids: Array.from({ length: 101 }, () => randomUUID()) },
        { from: '2027-03-28T00:00' },
        { from: '2027-03-28T00:00:00.0001Z' },
        { to: range.from },
        { to: '2027-03-27T22:59Z' },
        { to: '2027-06-28T23:00:00.001Z' },
      ]) {
        expect(
          (await client.send(board, { ...range, ids: [id], ...invalid })).errors?.[0]?.extensions,
        ).toMatchObject({ code: 'BAD_USER_INPUT' });
      }
    });

    it('E06-S11 invalidates from the original start when a version moves later and names the assigned machine', async () => {
      const { client, plant } = await place();
      const id = randomUUID();
      const created = await client.send<{ coreCreateCalendarVersion: { calendarId: string } }>(
        create,
        {
          input: { ...setup, id, effectiveFrom: '2027-03-01' },
        },
      );
      expect(created.errors).toBeUndefined();
      expect(
        (
          await client.send(update, {
            input: { ...pattern, id, expectedVersion: 1, effectiveFrom: '2027-03-08' },
          })
        ).errors,
      ).toBeUndefined();
      const equipmentId = await machine(client, 'A');
      const assigned = await client.send(assign, {
        input: {
          id: equipmentId,
          expectedVersion: 1,
          calendarId: created.data?.coreCreateCalendarVersion.calendarId,
        },
      });
      expect(assigned.errors).toBeUndefined();
      const events = await db.command(
        {
          principal: { type: 'system', id: 'calendar' },
          scopes: [plant],
          reason: 'Read calendar changes',
        },
        (tx) =>
          tx.query(
            `select entity_version::int as revision, data from core.event
        where scope_id=$1 and event='core.calendar.availability_changed' order by seq`,
            [plant],
          ),
      );
      const all = { plantId: plant, all: true, fromLocal: '2027-03-01', toLocal: null };
      expect(events.rows).toEqual([
        { revision: 1, data: all },
        { revision: 2, data: all },
        {
          revision: 3,
          data: {
            plantId: plant,
            all: false,
            equipmentIds: [equipmentId],
            fromLocal: null,
            toLocal: null,
          },
        },
      ]);
    });

    it('E06-S11 refuses more than 10,000 joined pattern rows even when few windows result', async () => {
      const { client, plant } = await configured();
      const ids = [await machine(client, 'A')];
      await db.command(
        {
          principal: { type: 'system', id: 'calendar' },
          scopes: [plant],
          reason: 'Ten versions, each with 25 shifts and 40 breaks per shift',
        },
        async (tx) => {
          await tx.query(
            `insert into core.calendar_version
          (scope_id, calendar_id, effective_from, cycle_weeks, week_rule)
          select scope_id, id, date '2027-03-01' + day, 25, 'anchored'
          from core.calendar cross join generate_series(0,9) day where scope_id=$1`,
            [plant],
          );
          await tx.query(
            `insert into core.calendar_shift
          (scope_id, version_id, week_index, iso_weekday, position, start_time, end_time)
          select scope_id, id, week, 1, 0, '06:00', '15:00'
          from core.calendar_version cross join generate_series(0,24) week
          where scope_id=$1 and effective_from >= '2027-03-01'`,
            [plant],
          );
          await tx.query(
            `insert into core.calendar_break
          (scope_id, version_id, shift_id, position, start_time, end_time)
          select scope_id, version_id, id, n, time '07:00' + n * interval '5 minutes',
            time '07:01' + n * interval '5 minutes'
          from core.calendar_shift cross join generate_series(0,39) n
          where scope_id=$1 and iso_weekday=1`,
            [plant],
          );
        },
      );
      const to = '2027-03-10T16:00Z';
      // Starting a day earlier also needs the preceding version and its night shift.
      const over = await client.send(board, { ids, from: '2027-03-01T00:00+01:00', to });
      expect(over.errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
        errorCode: 'core.calendar_pattern_limit',
      });
      const atLimit = await client.send(board, { ids, from: '2027-03-02T00:00+01:00', to });
      expect(atLimit.errors).toBeUndefined();
      expect(atLimit.data).toMatchObject({
        coreAvailability: { machines: [{ equipmentId: ids[0] }] },
      });
    });

    it('CAL1 keeps the previous version’s overnight shift and break when the new version starts at midnight', async () => {
      const { client } = await configured();
      const first = await machine(client, 'M1');
      const second = await machine(client, 'M2');
      const special = await client.send<{ coreCreateCalendarVersion: { calendarId: string } }>(
        create,
        {
          input: {
            ...pattern,
            calendarName: 'Night',
            id: randomUUID(),
            weeksJson: JSON.stringify([[{ ...shift, isoWeekday: 1 }]]),
          },
        },
      );
      const calendarId = special.data?.coreCreateCalendarVersion.calendarId;
      expect(calendarId).toBeTruthy();
      const next = await client.send(create, {
        input: {
          ...pattern,
          calendarId,
          id: randomUUID(),
          effectiveFrom: '2027-03-30',
          weeksJson: JSON.stringify([
            [{ isoWeekday: 2, start: '08:00', end: '16:00', breaks: [] }],
          ]),
        },
      });
      expect(next.errors).toBeUndefined();
      expect(
        (await client.send(assign, { input: { id: first, expectedVersion: 1, calendarId } }))
          .errors,
      ).toBeUndefined();
      expect(
        (
          await client.send(board, {
            ids: [first, second],
            from: '2027-03-30T00:00+02:00',
            to: '2027-03-30T09:00Z',
          })
        ).data,
      ).toEqual({
        coreAvailability: {
          revision: 4,
          machines: [
            {
              equipmentId: first,
              windows: [
                { from: '2027-03-29T22:10:00.000Z', to: '2027-03-30T04:00:00.000Z' },
                { from: '2027-03-30T06:00:00.000Z', to: '2027-03-30T09:00:00.000Z' },
              ],
            },
            { equipmentId: second, windows: [] },
          ],
        },
      });
    });

    it.each([
      ['2026-10-25', '2026-10-24T22:00Z', 25200],
      ['2027-03-28', '2027-03-27T23:00Z', 18000],
    ] as const)(
      'TC15 on %s keeps only the named machine open during a plant holiday',
      async (day, from, seconds) => {
        const { client, plant } = await configured();
        const first = await machine(client, 'M1');
        const second = await machine(client, 'M2');
        const closed = { ...holiday, startsLocal: `${day}T00:00`, endsLocal: `${day}T06:00` };
        await save(client, { ...closed, kind: 'overtime' });
        await save(client, closed);
        await save(client, { ...closed, kind: 'overtime', equipmentIds: [first] });
        const database = testApp.app.get<ScopedDatabase<unknown>>(DATABASE);
        const windows = (id: string, code: string) =>
          runAs(
            {
              userId: randomUUID(),
              plantId: plant,
              readScopes: [plant],
              writeScopes: [],
              scopes: new Map(),
            },
            () =>
              database.transaction(async (tx) => {
                const machine = await calendarForPlanning(tx, plant, id);
                if (!machine?.calendar) throw new Error('Missing machine calendar');
                return availability(
                  machine.calendar,
                  code,
                  Date.parse(from),
                  Date.parse(`${day}T10:00Z`),
                );
              }),
          );
        expect(await windows(first, 'M1')).toEqual([
          { fromMs: Date.parse(from), toMs: Date.parse(from) + seconds * 1000 },
        ]);
        expect(await windows(second, 'M2')).toEqual([]);
        const visible = { ids: [first, second], from, to: `${day}T10:00Z` };
        const answer = await client.send(board, visible);
        expect(answer.errors).toBeUndefined();
        expect(answer.data).toEqual({
          coreAvailability: {
            revision: 4,
            machines: [
              {
                equipmentId: first,
                windows: [
                  {
                    from: new Date(from).toISOString(),
                    to: new Date(Date.parse(from) + seconds * 1000).toISOString(),
                  },
                ],
              },
              { equipmentId: second, windows: [] },
            ],
          },
        });
        await save(client, { ...closed, equipmentIds: [first] });
        expect(await windows(first, 'M1')).toEqual([]);
        expect((await client.send(board, visible)).data).toEqual({
          coreAvailability: {
            revision: 5,
            machines: [first, second].map((equipmentId) => ({ equipmentId, windows: [] })),
          },
        });
      },
    );
  });

  it('refuses setup without calendar management rights', async () => {
    const { plant, slug, url, client } = await place();
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.equipment:read'] },
    ]);
    const reader = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
    expect(
      (await reader.send('{corePlantClock { timeZone }}')).errors?.[0]?.extensions,
    ).toMatchObject({ code: 'FORBIDDEN' });
    expect(
      (await reader.send(create, { input: { ...setup, id: randomUUID() } })).errors?.[0]
        ?.extensions,
    ).toMatchObject({ code: 'FORBIDDEN' });
    expect((await client.send(query)).data).toEqual({ coreCalendars: [] });
  });

  it('keeps shift patterns private from unrelated users at the same plant', async () => {
    const { plant, slug, url, client } = await place();
    expect(
      (await client.send(create, { input: { ...setup, id: randomUUID() } })).errors,
    ).toBeUndefined();
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.equipment:read'] },
    ]);
    const reader = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
    expect((await reader.send(query)).errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    expect((await reader.send('{ coreCalendarTimeZones }')).errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('E06-S05 lists server time zones that the plant clock can use', async () => {
    const { client } = await place();
    const result = await client.send<{ coreCalendarTimeZones: string[] }>(
      '{ coreCalendarTimeZones }',
    );
    expect(result.errors).toBeUndefined();
    const zones = result.data?.coreCalendarTimeZones ?? [];
    expect(zones).toEqual(expect.arrayContaining(['UTC', 'Europe/Stockholm', 'Asia/Kathmandu']));
    expect(zones).toEqual([...new Set(zones)].sort());
    const instant = Temporal.Instant.from('2026-01-01T00:00Z');
    for (const zone of zones) instant.toZonedDateTimeISO(zone);
  });

  it('uses the plant default unless the machine names another calendar of the same plant', async () => {
    const { client } = await place();
    const other = await place();
    const foreign = await other.client.send<{ coreCreateCalendarVersion: { calendarId: string } }>(
      create,
      { input: { ...setup, id: randomUUID() } },
    );
    const first = await client.send(create, { input: { ...setup, id: randomUUID() } });
    expect(first.errors).toBeUndefined();
    const special = await client.send<{ coreCreateCalendarVersion: { calendarId: string } }>(
      create,
      { input: { ...pattern, id: randomUUID(), calendarName: 'Night' } },
    );
    const calendarId = special.data?.coreCreateCalendarVersion.calendarId;
    expect(calendarId).toBeTruthy();
    const groupId = randomUUID();
    const group = await client.send(
      `mutation($input: CoreCreateEquipmentGroupInput!) {
      coreCreateEquipmentGroup(input:$input) { id }
    }`,
      { input: { id: groupId, name: 'Mills', code: 'M', scope: 'plant' } },
    );
    expect(group.errors).toBeUndefined();
    const id = randomUUID();
    const machine = await client.send(
      `mutation($input: CoreCreateEquipmentInput!) {
      coreCreateEquipment(input:$input) { calendarId }
    }`,
      { input: { id, name: 'Mill', code: 'M1', groupId } },
    );
    expect(machine.data).toEqual({ coreCreateEquipment: { calendarId: null } });
    const refused = await client.send(assign, {
      input: {
        id,
        expectedVersion: 1,
        calendarId: foreign.data?.coreCreateCalendarVersion.calendarId,
      },
    });
    expect(refused.errors?.[0]?.extensions).toMatchObject({ code: 'NOT_FOUND' });
    const assigned = await client.send(assign, { input: { id, expectedVersion: 1, calendarId } });
    expect(assigned.data).toEqual({ coreSetEquipmentCalendar: { id, calendarId, version: 2 } });
    expect((await client.send('{coreCalendars {name isDefault revision}}')).data).toEqual({
      coreCalendars: [
        { name: 'Mill', isDefault: true, revision: 3 },
        { name: 'Night', isDefault: false, revision: 3 },
      ],
    });
    const reset = await client.send(assign, { input: { id, expectedVersion: 2 } });
    expect(reset.data).toEqual({ coreSetEquipmentCalendar: { id, calendarId: null, version: 3 } });
  });

  it('CAL7 freezes the version at plant midnight, including its night shift and break', async () => {
    const { client, plant } = await place();
    const id = randomUUID();
    const answer = await client.send(create, { input: { ...setup, id } });
    expect(answer.errors).toBeUndefined();
    expect(answer.data).toMatchObject({
      coreCreateCalendarVersion: { id, cycleAnchor: '2026-10-19', frozen: true, version: 1 },
    });
    const edit = await client.send(update, {
      input: { ...pattern, id, expectedVersion: 1, effectiveFrom: '2027-08-16' },
    });
    expect(edit.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.calendar_frozen' });
    const context = {
      principal: { type: 'system', id: 'calendar' },
      scopes: [plant],
      reason: 'Check freeze triggers',
    } as const;
    for (const statement of [
      `insert into core.calendar_version (scope_id,calendar_id,effective_from,cycle_weeks,week_rule)
       select scope_id,calendar_id,effective_from-1,cycle_weeks,week_rule from core.calendar_version where id=$1`,
      'update core.calendar_version set effective_from = current_date + 365 where id = $1',
      'delete from core.calendar_shift where version_id = $1',
      "update core.calendar_break set start_time = time '00:01' where version_id = $1",
      `insert into core.calendar_break (scope_id,version_id,shift_id,position,start_time,end_time)
       select scope_id,version_id,id,1,'02:00','02:15' from core.calendar_shift where version_id = $1`,
    ]) {
      await expect(db.command(context, (tx) => tx.query(statement, [id]))).rejects.toThrow(
        'Calendar version is frozen',
      );
    }
    await expect(
      db.command({ ...context, writeScopes: [] }, (tx) =>
        tx.query('update core.plant set calendar_revision = 0 where id = $1', [plant]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect((await client.send(query)).data).toEqual({
      coreCalendars: [
        {
          name: 'Mill',
          isDefault: true,
          timeZone: setup.timeZone,
          productionDayStart: '06:00',
          versions: [{ id, weeksJson: pattern.weeksJson, weekRule: 'anchored', frozen: true }],
        },
      ],
    });
    expect((await (await place()).client.send(query)).data).toEqual({ coreCalendars: [] });
  });

  it('keeps the Saturday night shift and its midnight break on the old version when Sunday changes', async () => {
    const { client } = await place();
    const saturday = JSON.stringify([[shift]]);
    const sunday = JSON.stringify([[{ isoWeekday: 7, start: '08:00', end: '16:00', breaks: [] }]]);
    expect(
      (
        await client.send(create, {
          input: { ...setup, id: randomUUID(), effectiveFrom: '2026-10-26', weeksJson: saturday },
        })
      ).errors,
    ).toBeUndefined();
    expect(
      (
        await client.send(create, {
          input: { ...pattern, id: randomUUID(), effectiveFrom: '2026-11-01', weeksJson: sunday },
        })
      ).errors,
    ).toBeUndefined();
    expect(
      (await client.send('{coreCalendars {versions {effectiveFrom cycleAnchor weeksJson}}}')).data,
    ).toEqual({
      coreCalendars: [
        {
          versions: [
            { effectiveFrom: '2026-10-26', cycleAnchor: '2026-10-26', weeksJson: saturday },
            { effectiveFrom: '2026-11-01', cycleAnchor: '2026-10-26', weeksJson: sunday },
          ],
        },
      ],
    });
  });

  it('TC13 confirms Thursday and Sunday, accepts Monday and replaces a future pattern once', async () => {
    const { client } = await place();
    const id = randomUUID();
    for (const effectiveFrom of ['2027-08-12', '2027-08-15']) {
      const answer = await client.send(create, {
        input: { ...setup, id, effectiveFrom, confirmed: false },
      });
      expect(answer.errors?.[0]?.extensions).toMatchObject({
        errorCode: 'core.calendar_confirmation_required',
      });
    }
    expect((await client.send(query)).data).toEqual({ coreCalendars: [] });
    const input = { ...setup, id, effectiveFrom: '2027-08-16', confirmed: false };
    const first = await client.send(create, { input });
    expect(first.data).toMatchObject({
      coreCreateCalendarVersion: { id, version: 1, frozen: false },
    });
    expect(await client.send(create, { input })).toEqual(first);
    const weeksJson = JSON.stringify([[], [shift]]);
    const edit = {
      ...pattern,
      id,
      expectedVersion: 1,
      effectiveFrom: '2027-08-15',
      weekRule: 'isoParity',
      weeksJson,
    };
    expect((await client.send(update, { input: edit })).data).toEqual({
      coreUpdateCalendarVersion: { id, version: 2, weeksJson },
    });
    expect((await client.send(update, { input: edit })).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.version_conflict',
    });
    expect((await client.send(query)).data).toMatchObject({
      coreCalendars: [{ versions: [{ id, weekRule: 'isoParity', weeksJson }] }],
    });
  });

  it('CAL8 refuses ambiguous day starts, invalid patterns and changes to a configured clock', async () => {
    const { client } = await place();
    for (const [invalid, errorCode, field] of [
      [{ timeZone: 'Unknown/Zone' }, 'core.invalid_time_zone', 'timeZone'],
      [{ productionDayStart: '02:30' }, 'core.invalid_production_day_start', null],
      [{ weeksJson: '[' }, 'core.invalid_weeks_json', 'weeksJson'],
      [{ weeksJson: '[[]]' }, 'core.invalid_shift_pattern', 'weeksJson'],
      [
        { weeksJson: JSON.stringify([[{ ...shift, end: '22:00' }]]) },
        'core.invalid_shift_pattern',
        'weeksJson',
      ],
      [
        { weeksJson: JSON.stringify([[{ ...shift, breaks: [{ start: '05:45', end: '06:15' }] }]]) },
        'core.invalid_shift_pattern',
        'weeksJson',
      ],
      [
        { weeksJson: JSON.stringify([[{ ...shift, end: '24:00' }]]) },
        'core.invalid_shift_pattern',
        'weeksJson',
      ],
      [
        { weeksJson: JSON.stringify([[shift]]), weekRule: 'isoParity' },
        'core.calendar_parity_weeks_required',
        'weeksJson',
      ],
    ] as const) {
      const result = await client.send(create, {
        input: { ...setup, id: randomUUID(), ...invalid },
      });
      expect(result.errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
        errorCode,
        ...(field && { fieldErrors: [{ path: [field], code: errorCode }] }),
      });
    }
    expect(
      (await client.send(create, { input: { ...setup, id: randomUUID() } })).errors,
    ).toBeUndefined();
    for (const changed of [{ timeZone: 'UTC' }, { productionDayStart: '07:00' }]) {
      const result = await client.send(create, {
        input: { ...pattern, id: randomUUID(), effectiveFrom: '2027-08-16', ...changed },
      });
      expect(result.errors?.[0]?.extensions).toMatchObject({
        errorCode: 'core.plant_clock_frozen',
      });
    }
    const backdate = await client.send(create, {
      input: { ...pattern, id: randomUUID(), effectiveFrom: '2026-10-19' },
    });
    expect(backdate.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.calendar_frozen' });
  });
});
