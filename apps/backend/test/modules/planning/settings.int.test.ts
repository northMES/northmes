// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const fields = 'companyVersion plantVersion rules { key value source companyValue }';
const query = `{ planningSettings { ${fields} } }`;
const mutation = `mutation ($input: PlanningSaveSettingsInput!) {
  planningSaveSettings(input: $input) { ${fields} }
}`;

describe('E07-S08 planning settings', () => {
  const db = useTestDatabase();
  let host: TestApp;
  beforeAll(async () => {
    host = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await host.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await host.app.close();
  });

  async function at(scopeId: string, slug: string, permission = 'planning.settings:manage') {
    const { authorization, userId } = await signIn(host.app, db.ownerUrl, [
      { scopeId, permissions: [permission] },
    ]);
    const client = gqlClient(await host.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': slug },
    });
    return {
      userId,
      read: () => client.send(query),
      timeline: () =>
        client.send(
          `{planningTimelineSettings{deadlineRule frozenHours planningFactorSource planningFactor leadTimeBasis retoolOverlapsLeadTime}}`,
        ),
      board: () =>
        client.send('{ planningTimelineSettings { boardBlockFields boardHoverFields } }'),
      deadline: () => client.send('{ planningDeadlineRule { value source } }'),
      save: (changes: object, company = false, version = 0) =>
        client.send(mutation, {
          input: {
            changes: JSON.stringify(changes),
            company,
            version,
            reason: 'Pilot shift change',
          },
        }),
    };
  }

  it('E08-S02 restricts board edits and inherits ordered lists independently, including empty lists', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(company, slug);
    const reader = await at(plant, slug, 'planning.productionOrder:read');
    const boardBlockFields = ['erp:DRAWING_REV', 'machine', 'slot:connector.erpChange'];
    const boardHoverFields = ['priority', 'erp:PACKING', 'erp:Ritning å,ä'];
    expect((await reader.save({ boardBlockFields })).errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
    });
    expect((await manager.board()).errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    for (const patch of [
      { boardBlockFields: [...boardBlockFields, 'end', 'article'] },
      { boardHoverFields: ['article', 'article'] },
      { boardBlockFields: ['unknown'] },
      { boardHoverFields: ['erp:'] },
      { boardHoverFields: ['erp:   '] },
      { boardHoverFields: ['erp:bad\u0000key'] },
      { boardBlockFields: 'article' },
      { boardBlockFields: ['article', 'article'] },
      { boardHoverFields: [123] },
      { boardBlockFields: ['slot:'] },
    ])
      expect((await manager.save(patch)).errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
      });
    expect(
      (await manager.save({ boardBlockFields, boardHoverFields }, true)).errors,
    ).toBeUndefined();
    expect((await manager.save({ boardBlockFields: [] })).errors).toBeUndefined();
    expect((await manager.read()).data).toMatchObject({
      planningSettings: {
        rules: expect.arrayContaining([
          {
            key: 'boardBlockFields',
            source: 'plant',
            value: '[]',
            companyValue: JSON.stringify(boardBlockFields),
          },
        ]),
      },
    });
    expect((await reader.board()).data).toEqual({
      planningTimelineSettings: { boardBlockFields: [], boardHoverFields },
    });
    expect((await manager.save({ boardBlockFields: null }, false, 1)).errors).toBeUndefined();
    expect((await reader.board()).data).toEqual({
      planningTimelineSettings: { boardBlockFields, boardHoverFields },
    });
  });

  it('gives order readers only the effective timeline values at their plant', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(company, slug);
    expect((await manager.timeline()).errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    await manager.save(
      { planningFactorSource: 'factor', planningFactor: 0.85, frozenHours: 8 },
      true,
    );
    const plantManager = await at(plant, slug);
    await plantManager.save({ frozenHours: 2 });
    const reader = await at(plant, slug, 'planning.productionOrder:read');
    expect(await reader.timeline()).toMatchObject({
      data: {
        planningTimelineSettings: {
          deadlineRule: 'startOfDay',
          frozenHours: 2,
          planningFactorSource: 'factor',
          planningFactor: 0.85,
          leadTimeBasis: 'elapsed',
          retoolOverlapsLeadTime: true,
        },
      },
    });
    expect((await reader.read()).errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    await plantManager.save({ planningFactorSource: 'none' }, false, 1);
    expect(await reader.timeline()).toMatchObject({
      data: { planningTimelineSettings: { planningFactorSource: 'none', planningFactor: null } },
    });
  });

  it('refuses a reader at the plant and a plant manager at the company', async () => {
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { name: 'Pilot', plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const reader = await at(plant, slug, 'planning.productionOrder:read');
    const manager = await at(plant, slug);
    for (const result of [
      await reader.read(),
      await reader.save({ frozenHours: 4 }),
      await manager.save({ frozenHours: 4 }, true),
    ]) {
      expect(result.errors?.[0]?.extensions).toMatchObject({
        code: 'FORBIDDEN',
        errorCode: 'core.forbidden',
      });
    }
    expect(await manager.read()).toMatchObject({
      data: { planningSettings: { companyVersion: 0, plantVersion: 0 } },
    });
  });

  it('exposes the effective deadline rule to order readers without granting settings access', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(company, slug);
    const reader = await at(plant, slug, 'planning.productionOrder:read');
    expect((await manager.deadline()).errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    expect((await reader.read()).errors?.[0]?.extensions).toMatchObject({ code: 'FORBIDDEN' });
    expect((await reader.deadline()).data).toEqual({
      planningDeadlineRule: { value: 'startOfDay', source: 'default' },
    });
    await manager.save({ deadlineRule: 'endOfShift' }, true);
    expect((await reader.deadline()).data).toEqual({
      planningDeadlineRule: { value: 'endOfShift', source: 'company' },
    });
    await manager.save({ deadlineRule: 'startOfDay' });
    expect((await reader.deadline()).data).toEqual({
      planningDeadlineRule: { value: 'startOfDay', source: 'plant' },
    });
  });

  it('refuses invalid patches and accepts only one concurrent first save', async () => {
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(plant, slug);
    for (const [patch, errorCode] of [
      [{ unknown: null }, 'planning.settings.invalid_changes'],
      [{ frozenHours: -2 }, 'planning.settings.invalid_value'],
      [{ planningFactorSource: 'factor' }, 'planning.settings.factor_required'],
    ] as const) {
      expect((await manager.save(patch)).errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
        errorCode,
        fieldErrors: [{ path: ['changes'], code: errorCode }],
      });
    }
    const results = await Promise.all([
      manager.save({ frozenHours: 1 }),
      manager.save({ frozenHours: 2 }),
    ]);
    expect(results.filter((result) => result.data)).toHaveLength(1);
    expect(results.find((result) => result.errors)?.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('E06-S08 counts role and assignment changes in the configuration revision', async () => {
    const {
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plants: 1 });
    if (!plant || !slug) throw new Error('Missing plant');
    const revision = () =>
      db.command(
        { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'Check revision' },
        async (tx) =>
          Number((await tx.query('select revision from core.config_revision')).rows[0].revision),
      );
    const before = await revision();
    await at(plant, slug);
    expect(await revision()).toBe(before + 2);
  });

  it('keeps fields written by a newer version when an older version edits another rule', async () => {
    const {
      company,
      plants: [plant],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl);
    if (!plant || !slug) throw new Error('Missing plant');
    const manager = await at(plant, slug);
    const reader = await at(plant, slug, 'planning.productionOrder:read');
    const context = {
      principal: { type: 'system' as const, id: 'fixture' },
      scopes: [plant, company],
      reason: 'Compatibility',
    };
    await db.command(context, async (tx) => {
      await tx.query(
        `insert into core.settings_change(scope_id,module_id,version,actor_id,reason,overrides)
       values ($1,'planning',1,$2,'Newer version','{"futureLimit":20,"deadlineRule":"endOfShift"}')`,
        [company, manager.userId],
      );
      await tx.query(
        `insert into core.settings_change(scope_id,module_id,version,actor_id,reason,overrides,requires_company_keys)
       values ($1,'planning',1,$2,'Newer version','{"futureRule":{"delay":3},"frozenHours":4}','{futureLimit}')`,
        [plant, manager.userId],
      );
    });
    expect(await manager.read()).toMatchObject({ data: { planningSettings: { plantVersion: 1 } } });
    expect((await reader.deadline()).data).toEqual({
      planningDeadlineRule: { value: 'endOfShift', source: 'company' },
    });
    expect(
      await manager.save({ frozenHours: 0, retoolOverlapsLeadTime: false }, false, 1),
    ).toMatchObject({
      data: { planningSaveSettings: { plantVersion: 2 } },
    });
    expect((await reader.timeline()).data).toMatchObject({
      planningTimelineSettings: { frozenHours: 0, retoolOverlapsLeadTime: false },
    });
    const { rows } = await db.command(context, (tx) =>
      tx.query('select overrides,requires_company_keys from core.settings_change where version=2'),
    );
    expect(rows).toEqual([
      {
        overrides: { futureRule: { delay: 3 }, frozenHours: 0, retoolOverlapsLeadTime: false },
        requires_company_keys: ['futureLimit'],
      },
    ]);
  });

  it('serializes a plant choosing a factor against the company removing it', async () => {
    const {
      company,
      slugs: [a, b],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!a || !b) throw new Error('Missing plants');
    const first = await at(company, a);
    const second = await at(company, b);
    expect((await first.save({ planningFactor: 0.75 }, true)).errors).toBeUndefined();
    const answers = await Promise.all([
      first.save({ planningFactor: null }, true, 1),
      second.save({ planningFactorSource: 'factor' }),
    ]);
    expect(answers.filter((answer) => answer.data)).toHaveLength(1);
    expect(answers.find((answer) => answer.errors)?.errors?.[0]?.extensions).toMatchObject({
      code: 'BAD_USER_INPUT',
    });
  });

  it('lets a plant inherit the factor and refuses to remove it while another plant needs it', async () => {
    const {
      company,
      slugs: [a, b],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!a || !b) throw new Error('Missing plants');
    const first = await at(company, a);
    const second = await at(company, b);
    expect((await first.save({ planningFactor: 0.75 }, true)).errors).toBeUndefined();
    expect((await second.save({ planningFactorSource: 'factor' })).errors).toBeUndefined();
    expect((await second.save({ planningFactor: 0.9 }, false, 1)).errors).toBeUndefined();
    expect((await second.save({ planningFactor: null }, false, 2)).errors).toBeUndefined();
    expect(
      (await first.save({ planningFactor: null }, true, 1)).errors?.[0]?.extensions,
    ).toMatchObject({ code: 'BAD_USER_INPUT' });
    expect((await second.save({ planningFactorSource: 'none' }, false, 3)).errors).toBeUndefined();
    expect((await first.save({ planningFactor: null }, true, 1)).errors).toBeUndefined();
  });

  it('persists sparse changes, inherits per field and clears a plant override without changing a sibling', async () => {
    const {
      company,
      plants: [plant],
      slugs: [a, b],
    } = await givenCompany(db.ownerUrl, { plants: 2 });
    if (!plant || !a || !b) throw new Error('Missing plants');
    const manager = await at(company, a);
    const sibling = await at(company, b);
    expect(await manager.save({ deadlineRule: 'endOfShift', frozenHours: 8 }, true)).toMatchObject({
      data: { planningSaveSettings: { companyVersion: 1 } },
    });
    expect(await manager.save({ frozenHours: 0, retoolOverlapsLeadTime: false })).toMatchObject({
      data: { planningSaveSettings: { plantVersion: 1 } },
    });
    const rule = (key: string, value: string, source: string) =>
      expect.objectContaining({ key, value, source });
    expect(await manager.read()).toMatchObject({
      data: {
        planningSettings: {
          rules: expect.arrayContaining([
            rule('deadlineRule', 'endOfShift', 'company'),
            rule('frozenHours', '0', 'plant'),
            rule('leadTimeBasis', 'elapsed', 'default'),
          ]),
        },
      },
    });
    expect(await sibling.read()).toMatchObject({
      data: {
        planningSettings: { rules: expect.arrayContaining([rule('frozenHours', '8', 'company')]) },
      },
    });
    expect((await manager.save({ frozenHours: 4 })).errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
    });
    expect(await manager.save({ frozenHours: null }, false, 1)).toMatchObject({
      data: {
        planningSaveSettings: {
          rules: expect.arrayContaining([
            rule('frozenHours', '8', 'company'),
            rule('retoolOverlapsLeadTime', 'false', 'plant'),
          ]),
        },
      },
    });
    const history = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plant], reason: 'Check history' },
      (tx) =>
        tx.query(
          'select actor_id, reason, version, revision from core.settings_change order by version',
        ),
    );
    expect(history.rows).toMatchObject([
      { actor_id: manager.userId, reason: 'Pilot shift change', version: 1 },
      { version: 2 },
    ]);
    expect(Number(history.rows[1]?.revision)).toBe(Number(history.rows[0]?.revision) + 1);
  });
});
