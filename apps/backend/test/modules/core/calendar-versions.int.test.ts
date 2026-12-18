// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import { givenCompany, hostFactory, signIn, signInAt } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { Client } from 'pg';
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

  it('CAL7 freezes the version at plant midnight, including its night shift and break', async () => {
    const owner = new Client({ connectionString: db.ownerUrl });
    await owner.connect();
    try {
      await owner.query(`set role nm_mod_core;
        create or replace function core.clock_now() returns timestamptz language sql stable
        as $$ select timestamptz '2026-10-24T22:30Z' $$`);
    } finally {
      await owner.end();
    }
    const { client } = await place();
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
});
