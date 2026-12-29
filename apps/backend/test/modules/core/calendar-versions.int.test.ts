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
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const create = `mutation($input: CoreCreateCalendarVersionInput!) {
  coreCreateCalendarVersion(input: $input) { id calendarId effectiveFrom cycleAnchor version frozen }
}`;
const update = `mutation($input: CoreUpdateCalendarVersionInput!) {
  coreUpdateCalendarVersion(input: $input) { id version weeksJson }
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

  it('refuses setup without calendar management rights', async () => {
    const { plant, slug, url, client } = await place();
    const { authorization } = await signIn(testApp.app, db.ownerUrl, [
      { scopeId: plant, permissions: ['core.equipment:read'] },
    ]);
    const reader = gqlClient(url, { headers: { authorization, 'x-northmes-plant': slug } });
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
    const assign = `mutation($input: CoreSetEquipmentCalendarInput!) {
      coreSetEquipmentCalendar(input:$input) { id calendarId version }
    }`;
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
    for (const invalid of [
      { timeZone: 'Unknown/Zone' },
      { productionDayStart: '02:30' },
      { weeksJson: '[[]]' },
      { weeksJson: JSON.stringify([[{ ...shift, end: '22:00' }]]) },
      { weeksJson: JSON.stringify([[{ ...shift, breaks: [{ start: '05:45', end: '06:15' }] }]]) },
      { weeksJson: JSON.stringify([[{ ...shift, end: '24:00' }]]) },
      { weeksJson: JSON.stringify([[shift]]), weekRule: 'isoParity' },
    ]) {
      const result = await client.send(create, {
        input: { ...setup, id: randomUUID(), ...invalid },
      });
      expect(result.errors?.[0]?.extensions).toMatchObject({ code: 'BAD_USER_INPUT' });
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
