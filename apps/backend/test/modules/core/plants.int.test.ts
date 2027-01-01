// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  givenArticle,
  givenCompany,
  hostFactory,
  queryAsCore,
  signIn,
} from '@northmes/backend/testing';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const companiesQuery = '{ coreCompanies { id name plants { id slug name } } }';
const rename = `mutation ($input: CoreRenamePlantInput!) {
  coreRenamePlant(input: $input) { id name slug version }
}`;

const articleCodes = '{ coreArticles(orderBy: { field: CODE }) { edges { node { code } } } }';

const updateMutation = `mutation ($input: CoreUpdateArticleInput!) {
  coreUpdateArticle(input: $input) { id code name version }
}`;

const articleQuery = 'query ($id: ID!) { coreArticle(id: $id) { code name version } }';

/** A planner's permissions on articles: read and change them. */
const planner = ['core.article:read', 'core.article:update'];

describe('companies, plants and the request plant', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;

  beforeAll(async () => {
    testApp = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await testApp.app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await testApp?.app.close();
  });

  function app() {
    if (!testApp) throw new Error('the test app did not start');
    return testApp.app;
  }

  /** Sends one operation with the user's JWT, and with x-northmes-plant when plant is given. */
  async function send<Data>(
    authorization: string,
    plant: string | undefined,
    document: string,
    variables?: Record<string, unknown>,
  ) {
    const headers: Record<string, string> = { authorization };
    if (plant !== undefined) headers['x-northmes-plant'] = plant;
    return gqlClient(await app().getUrl(), { headers }).send<Data>(document, variables);
  }

  it('E05-S15 refuses a rename with format rights alone or outside the selected plant', async () => {
    const {
      company,
      plants: [west = '', east = ''],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, {
      plantNames: ['West', 'East'],
    });
    const reader = await signIn(app(), db.ownerUrl, [
      { scopeId: west, permissions: ['core.settings:manage'] },
    ]);
    const admin = await signIn(app(), db.ownerUrl, [
      { scopeId: company, permissions: ['core.plant:update'] },
    ]);
    const input = { id: west, expectedVersion: 1, name: 'Changed' };
    expect(
      (await send(reader.authorization, slug, rename, { input })).errors?.[0]?.extensions
        ?.errorCode,
    ).toBe('core.forbidden');
    expect(
      (await send(admin.authorization, slug, rename, { input: { ...input, id: east } })).errors?.[0]
        ?.extensions?.code,
    ).toBe('NOT_FOUND');
    expect(
      (await send(admin.authorization, undefined, rename, { input })).errors?.[0]?.extensions
        ?.errorCode,
    ).toBe('core.plant_forbidden');
    expect((await send(admin.authorization, slug, companiesQuery)).data).toMatchObject({
      coreCompanies: [
        {
          plants: [
            { id: east, name: 'East' },
            { id: west, name: 'West' },
          ],
        },
      ],
    });
  });

  it('E05-S15 saves one concurrent rename and preserves the plant address', async () => {
    const {
      plants: [id = ''],
      slugs: [slug],
    } = await givenCompany(db.ownerUrl, { plantNames: ['West'] });
    const { authorization } = await signIn(app(), db.ownerUrl, [
      { scopeId: id, permissions: ['core.plant:update'] },
    ]);
    const save = (name: string) =>
      send<{ coreRenamePlant: { name: string } }>(authorization, slug, rename, {
        input: { id, expectedVersion: 1, name },
      });
    const results = await Promise.all([save('  North '), save('South')]);
    const saved = results.find((r) => r.data?.coreRenamePlant)?.data?.coreRenamePlant;
    expect(['North', 'South']).toContain(saved?.name);
    expect(
      results.filter((r) => r.errors?.[0]?.extensions?.errorCode === 'core.version_conflict'),
    ).toHaveLength(1);
    expect(
      (await send(authorization, slug, '{ coreCompanies { plants { id slug name version } } }'))
        .data,
    ).toEqual({
      coreCompanies: [{ plants: [{ id, slug, name: saved?.name, version: 2 }] }],
    });
  });

  /** Writes one article assigned to the plant `plant` and returns its id. */
  function articleAt(plant: string, code: string): Promise<string> {
    return givenArticle(db.ownerUrl, { code, name: code, plants: [plant] });
  }

  it('E05-S03 company links avoid reserved paths and suffix collisions, including concurrent creates', async () => {
    const first = await givenCompany(db.ownerUrl, { name: 'Åre & Sons' });
    const second = await givenCompany(db.ownerUrl, { name: 'Are Sons 2' });
    const [third, fourth] = await Promise.all([
      givenCompany(db.ownerUrl, { name: 'Are Sons' }),
      givenCompany(db.ownerUrl, { name: 'Are Sons' }),
    ]);
    const reserved = await givenCompany(db.ownerUrl, { name: 'Settings' });
    const user = await signIn(
      app(),
      db.ownerUrl,
      [first, second, third, fourth, reserved].map(({ company }) => ({
        scopeId: company,
        permissions: planner,
      })),
    );
    const answer = await send<{ coreCompanies: { slug: string }[] }>(
      user.authorization,
      undefined,
      '{ coreCompanies { slug } }',
    );
    expect(answer.errors).toBeUndefined();
    expect(answer.data?.coreCompanies.map(({ slug }) => slug).sort()).toEqual([
      'are-sons',
      'are-sons-2',
      'are-sons-3',
      'are-sons-4',
      'settings-2',
    ]);
  });

  it('E05-S03 coreCompanies lists the plants a user can open from its role assignments, grouped by company and sorted by name', async () => {
    const zeta = await givenCompany(db.ownerUrl, {
      name: 'Zeta Works',
      plantNames: ['Weld shop', 'Assembly'],
    });
    const alpha = await givenCompany(db.ownerUrl, {
      name: 'Alpha Metals',
      plantNames: ['North', 'South'],
    });
    await givenCompany(db.ownerUrl, { name: 'Another company' });
    const user = await signIn(app(), db.ownerUrl, [
      { scopeId: zeta.company, permissions: ['core.article:read'] },
      { scopeId: alpha.plants[1] ?? '', permissions: ['core.article:read'] },
    ]);

    const answer = await send(user.authorization, undefined, companiesQuery);

    expect(answer).toEqual({
      status: 200,
      data: {
        coreCompanies: [
          {
            id: alpha.company,
            name: 'Alpha Metals',
            plants: [{ id: alpha.plants[1], slug: alpha.slugs[1], name: 'South' }],
          },
          {
            id: zeta.company,
            name: 'Zeta Works',
            plants: [
              { id: zeta.plants[1], slug: zeta.slugs[1], name: 'Assembly' },
              { id: zeta.plants[0], slug: zeta.slugs[0], name: 'Weld shop' },
            ],
          },
        ],
      },
    });
  });

  it('E05-S03 a request at a plant the user can open lists all of its plants, not only the request plant', async () => {
    const { company, plants, slugs } = await givenCompany(db.ownerUrl, {
      name: 'Two plants',
      plantNames: ['Plant A', 'Plant B'],
    });
    const user = await signIn(app(), db.ownerUrl, [{ scopeId: company, permissions: planner }]);

    const answer = await send<{ coreCompanies: { plants: { id: string }[] }[] }>(
      user.authorization,
      slugs[1],
      companiesQuery,
    );

    expect(answer.data?.coreCompanies.flatMap((each) => each.plants.map(({ id }) => id))).toEqual(
      plants,
    );
  });

  it('E05-S03 x-northmes-plant naming a plant the user holds no role at, or no plant at all, is FORBIDDEN with core.plant_forbidden and no data', async () => {
    const { plants, slugs } = await givenCompany(db.ownerUrl, { plants: 2 });
    const other = await givenCompany(db.ownerUrl);
    const user = await signIn(app(), db.ownerUrl, [
      { scopeId: plants[0] ?? '', permissions: planner },
    ]);

    const answers = await Promise.all(
      [slugs[1], other.slugs[0], 'no-such-plant'].map((plant) =>
        send(user.authorization, plant, articleCodes),
      ),
    );

    for (const [index, answer] of answers.entries()) {
      // The request fails before any field runs, so the answer holds no data (GraphQL spec 7.1.2).
      expect(answer.data, `answer ${index}`).toBeUndefined();
      expect(answer.errors, `answer ${index}`).toMatchObject([
        { extensions: { code: 'FORBIDDEN', errorCode: 'core.plant_forbidden' } },
      ]);
    }
    // The answer for a plant of another company and for no plant at all read the same.
    expect(answers[1]?.errors?.[0]?.message).toBe(
      answers[2]?.errors?.[0]?.message.replace('no-such-plant', other.slugs[0] ?? ''),
    );
  });

  it('E05-S03 the header must pair the plant with its own company, even with access to both companies', async () => {
    const east = await givenCompany(db.ownerUrl, { name: 'East Works', plants: 1 });
    const west = await givenCompany(db.ownerUrl, { name: 'West Works', plants: 1 });
    const { authorization } = await signIn(app(), db.ownerUrl, [
      { scopeId: east.company, permissions: planner },
      { scopeId: west.company, permissions: planner },
    ]);
    await articleAt(east.plants[0] ?? '', 'EAST');
    const slug = east.slugs[0];
    for (const header of [`west-works/${slug}`, `east-works//${slug}`, `east-works/${slug}/`]) {
      const answer = await send(authorization, header, articleCodes);
      expect(answer.data).toBeUndefined();
      expect(answer.errors?.[0]?.extensions?.errorCode).toBe('core.plant_forbidden');
    }
    expect((await send(authorization, `east-works/${slug}`, articleCodes)).data).toEqual({
      coreArticles: { edges: [{ node: { code: 'EAST' } }] },
    });
  });

  it('E05-S03 a bare slug needs exactly one accessible match and a qualified slug never falls back', async () => {
    const a = await givenCompany(db.ownerUrl, { name: 'Red Mill', plants: 2 });
    const b = await givenCompany(db.ownerUrl, { name: 'Blue Mill', plants: 1 });
    const [red = '', sibling = ''] = a.plants;
    const [blue = ''] = b.plants;
    await queryAsCore(db.ownerUrl, 'update core.plant set slug = $1 where id in ($2, $3)', [
      'north',
      red,
      blue,
    ]);
    await articleAt(red, 'RED');
    await articleAt(blue, 'BLUE');
    const both = await signIn(app(), db.ownerUrl, [
      { scopeId: a.company, permissions: planner },
      { scopeId: b.company, permissions: planner },
    ]);
    const one = await signIn(app(), db.ownerUrl, [
      { scopeId: sibling, permissions: planner },
      { scopeId: blue, permissions: planner },
    ]);
    for (const answer of [
      await send(both.authorization, 'north', articleCodes),
      await send(one.authorization, 'red-mill/north', articleCodes),
    ]) {
      expect(answer.data).toBeUndefined();
      expect(answer.errors?.[0]?.extensions?.errorCode).toBe('core.plant_forbidden');
    }
    for (const [user, header, code] of [
      [both, 'red-mill/north', 'RED'],
      [both, 'blue-mill/north', 'BLUE'],
      [one, 'north', 'BLUE'],
    ] as const) {
      expect((await send(user.authorization, header, articleCodes)).data).toEqual({
        coreArticles: { edges: [{ node: { code } }] },
      });
    }
  });

  it('E05-S04 a request reads the articles of the company assigned to its own plant or to All plants, never those of another plant where the user holds a role', async () => {
    const { company, plants, slugs } = await givenCompany(db.ownerUrl, { plants: 2 });
    const [plantA = '', plantB = ''] = plants;
    await givenArticle(db.ownerUrl, { code: 'CO-1', name: 'CO-1', company, allPlants: true });
    await articleAt(plantA, 'PA-1');
    await articleAt(plantB, 'PB-1');
    const user = await signIn(app(), db.ownerUrl, [
      { scopeId: plantA, permissions: planner },
      { scopeId: plantB, permissions: planner },
    ]);

    const atA = await send<{ coreArticles: { edges: { node: { code: string } }[] } }>(
      user.authorization,
      slugs[0],
      articleCodes,
    );
    const withoutPlant = await send(user.authorization, undefined, articleCodes);

    expect(atA.data?.coreArticles.edges.map(({ node }) => node.code)).toEqual(['CO-1', 'PA-1']);
    // Without a plant, coreArticles needs the company it reads, so it reads nothing (ADR 0066).
    expect(withoutPlant.data).toBeNull();
    expect(withoutPlant.errors?.[0]?.extensions?.errorCode).toBe('core.forbidden');
  });

  it('E05-S04 a request writes only its own plant: an article at another plant where the user may write is FORBIDDEN and keeps its version', async () => {
    const { plants, slugs } = await givenCompany(db.ownerUrl, { plants: 2 });
    const [plantA = '', plantB = ''] = plants;
    const articleB = await articleAt(plantB, 'PB-2');
    const user = await signIn(app(), db.ownerUrl, [
      { scopeId: plantA, permissions: planner },
      { scopeId: plantB, permissions: planner },
    ]);

    const atA = await send(user.authorization, slugs[0], updateMutation, {
      input: { id: articleB, expectedVersion: 1, code: 'PB-2', name: 'Changed at A' },
    });
    const atB = await send(user.authorization, slugs[1], articleQuery, { id: articleB });

    expect(atA).toMatchObject({
      data: null,
      errors: [{ extensions: { code: 'FORBIDDEN', errorCode: 'core.forbidden' } }],
    });
    expect(atB.data).toEqual({ coreArticle: { code: 'PB-2', name: 'PB-2', version: 1 } });
  });
});
