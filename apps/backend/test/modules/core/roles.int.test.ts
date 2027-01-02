// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type Grant, givenCompany, hostFactory, signIn } from '@northmes/backend/testing';
import {
  createTestApp,
  type GqlClient,
  gqlClient,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { correlationId } from '../../fixtures/graphql/correlation-id.ts';

const rolesQuery = `{
  coreRoles {
    id key name origin moduleId permissions version
    holders { scope { kind name } user { username } }
  }
}`;

interface RoleAnswer {
  id: string;
  key: string;
  name: string;
  origin: 'MODULE' | 'CUSTOM';
  moduleId: string | null;
  permissions: string[];
  version: number;
  holders: { scope: { kind: string; name: string }; user: { username: string } }[];
}

const catalogQuery = `{
  corePermissionCatalog {
    moduleId
    resources { resource permissions { key action installed } }
  }
}`;

interface CatalogAnswer {
  corePermissionCatalog: {
    moduleId: string;
    resources: {
      resource: string;
      permissions: { key: string; action: string; installed: boolean }[];
    }[];
  }[];
}

describe('the roles of a company and the permission catalog', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;

  beforeAll(async () => {
    testApp = await createTestApp({ modules: ['core', 'planning'], hostFactory, database: db });
    await testApp.app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await testApp?.app.close();
  });

  /** A client signed in as a fresh user with these grants, at the plant with this slug. */
  async function clientWith(
    grants: readonly Grant[],
    plant: string,
  ): Promise<GqlClient & { username: string }> {
    if (!testApp) throw new Error('the test app did not start');
    const { authorization, username } = await signIn(testApp.app, db.ownerUrl, grants);
    const client = gqlClient(await testApp.app.getUrl(), {
      headers: { authorization, 'x-northmes-plant': plant },
    });
    return Object.assign(client, { username });
  }

  it("E05-S06 coreRoles lists the default roles of the installed modules and the company's custom roles, each with its permissions", async () => {
    const { company, slugs } = await givenCompany(db.ownerUrl, { name: 'Acme AB' });
    const client = await clientWith(
      [{ scopeId: company, permissions: ['core.role:read'] }],
      slugs[0] ?? '',
    );

    const answer = await client.send<{ coreRoles: RoleAnswer[] }>(rolesQuery);

    expect(answer.errors).toBeUndefined();
    const roles = answer.data?.coreRoles ?? [];
    expect(
      roles
        .filter(({ origin }) => origin === 'MODULE')
        .map(({ key, name, moduleId, version }) => ({ key, name, moduleId, version })),
    ).toEqual([
      { key: 'core-company-admin', name: 'Company admin', moduleId: 'core', version: 1 },
      { key: 'planning-planner', name: 'Planner', moduleId: 'planning', version: 1 },
      { key: 'core-plant-admin', name: 'Plant admin', moduleId: 'core', version: 1 },
      { key: 'planning-viewer', name: 'Viewer', moduleId: 'planning', version: 1 },
    ]);
    const planner = roles.find(({ key }) => key === 'planning-planner')?.permissions;
    expect(planner).toEqual([
      'core.article:read',
      'core.calendar:read',
      'core.customer:read',
      'core.equipment:read',
      'core.equipmentGroup:read',
      'core.routing:read',
      'core.tool:read',
      'core.warehouse:read',
      'planning.customerOrder:assign',
      'planning.customerOrder:create',
      'planning.customerOrder:read',
      'planning.customerOrder:supply',
      'planning.customerOrder:update',
      'planning.jobOrder:lock',
      'planning.jobOrder:schedule',
      'planning.productionOrder:create',
      'planning.productionOrder:read',
      'planning.productionOrder:release',
      'planning.productionOrder:update',
    ]);
    expect(roles.find(({ key }) => key === 'planning-viewer')?.permissions).toEqual([
      'core.article:read',
      'planning.productionOrder:read',
    ]);
    expect(roles.find(({ key }) => key === 'core-company-admin')?.permissions).toContain(
      'core.role:manage',
    );
    // signIn gave the reader a custom role of the company that holds core.role:read.
    expect(
      roles
        .filter(({ origin }) => origin === 'CUSTOM')
        .map(({ permissions, moduleId, holders }) => ({ permissions, moduleId, holders })),
    ).toEqual([
      {
        permissions: ['core.role:read'],
        moduleId: null,
        holders: [
          { scope: { kind: 'COMPANY', name: 'Acme AB' }, user: { username: client.username } },
        ],
      },
    ]);
  });

  it("E05-S06 a role's holders are those at the company and at the request's plant, never at a sibling plant", async () => {
    const { company, plants, slugs } = await givenCompany(db.ownerUrl, {
      plantNames: ['Plant A', 'Plant B'],
    });
    const [plantA = '', plantB = ''] = plants;
    const atA = await clientWith(
      [
        { scopeId: plantA, permissions: ['core.role:read', 'core.article:read'] },
        { scopeId: plantB, permissions: ['core.role:read', 'core.article:read'] },
      ],
      slugs[0] ?? '',
    );

    const answer = await atA.send<{ coreRoles: RoleAnswer[] }>(rolesQuery);

    const held = (answer.data?.coreRoles ?? []).filter(({ holders }) => holders.length > 0);
    expect(held.map(({ holders }) => holders)).toEqual([
      [{ scope: { kind: 'PLANT', name: 'Plant A' }, user: { username: atA.username } }],
    ]);
    expect(company).not.toBe('');
  });

  it('E05-S06 coreRoles needs core.role:read at the plant', async () => {
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const client = await clientWith(
      [{ scopeId: plants[0] ?? '', permissions: ['core.article:read'] }],
      slugs[0] ?? '',
    );

    const answer = await client.send(rolesQuery);

    expect(answer.data).toBeNull();
    expect(answer.errors?.map(({ extensions }) => extensions)).toEqual([
      { code: 'FORBIDDEN', errorCode: 'core.forbidden', correlationId },
    ]);
  });

  it('E05-S06 corePermissionCatalog lists every permission of the catalog, grouped by module and resource', async () => {
    const { plants, slugs } = await givenCompany(db.ownerUrl);
    const client = await clientWith(
      [{ scopeId: plants[0] ?? '', permissions: ['core.role:read'] }],
      slugs[0] ?? '',
    );

    const answer = await client.send<CatalogAnswer>(catalogQuery);

    expect(answer.errors).toBeUndefined();
    const modules = answer.data?.corePermissionCatalog ?? [];
    expect(modules.map(({ moduleId }) => moduleId)).toEqual(['core', 'planning']);
    expect(modules[1]).toEqual({
      moduleId: 'planning',
      resources: [
        {
          resource: 'planning.customerOrder',
          permissions: [
            { key: 'planning.customerOrder:assign', action: 'assign', installed: true },
            { key: 'planning.customerOrder:create', action: 'create', installed: true },
            { key: 'planning.customerOrder:read', action: 'read', installed: true },
            { key: 'planning.customerOrder:supply', action: 'supply', installed: true },
            { key: 'planning.customerOrder:update', action: 'update', installed: true },
          ],
        },
        {
          resource: 'planning.jobOrder',
          permissions: [
            { key: 'planning.jobOrder:breakLock', action: 'breakLock', installed: true },
            { key: 'planning.jobOrder:lock', action: 'lock', installed: true },
            { key: 'planning.jobOrder:schedule', action: 'schedule', installed: true },
          ],
        },
        {
          resource: 'planning.productionOrder',
          permissions: [
            { key: 'planning.productionOrder:create', action: 'create', installed: true },
            { key: 'planning.productionOrder:read', action: 'read', installed: true },
            { key: 'planning.productionOrder:release', action: 'release', installed: true },
            { key: 'planning.productionOrder:update', action: 'update', installed: true },
          ],
        },
        {
          resource: 'planning.settings',
          permissions: [{ key: 'planning.settings:manage', action: 'manage', installed: true }],
        },
        {
          resource: 'planning.stock',
          permissions: [
            { key: 'planning.stock:count', action: 'count', installed: true },
            { key: 'planning.stock:read', action: 'read', installed: true },
          ],
        },
      ],
    });
    expect(modules[0]?.resources.map(({ resource }) => resource)).toEqual([
      'core.article',
      'core.articleGroup',
      'core.calendar',
      'core.customer',
      'core.dashboardTab',
      'core.equipment',
      'core.equipmentGroup',
      'core.integration',
      'core.plant',
      'core.role',
      'core.roleAssignment',
      'core.routing',
      'core.settings',
      'core.tool',
      'core.user',
      'core.warehouse',
    ]);
  });

  it("E05-S06 coreRole reads a role of the request's company, and a role of another company as null", async () => {
    const acme = await givenCompany(db.ownerUrl, { name: 'Acme AB' });
    const nordic = await givenCompany(db.ownerUrl, { name: 'Nordic Tools AB' });
    const acmeReader = await clientWith(
      [{ scopeId: acme.company, permissions: ['core.role:read'] }],
      acme.slugs[0] ?? '',
    );
    const nordicReader = await clientWith(
      [{ scopeId: nordic.company, permissions: ['core.role:read'] }],
      nordic.slugs[0] ?? '',
    );
    const roleOf = async (client: GqlClient) =>
      (await client.send<{ coreRoles: RoleAnswer[] }>(rolesQuery)).data?.coreRoles.find(
        ({ key }) => key === 'core-company-admin',
      )?.id ?? '';
    const acmeRole = await roleOf(acmeReader);
    const nordicRole = await roleOf(nordicReader);
    const roleQuery = 'query ($id: ID!) { coreRole(id: $id) { id } }';

    const own = await acmeReader.send<{ coreRole: { id: string } | null }>(roleQuery, {
      id: acmeRole,
    });
    const other = await acmeReader.send<{ coreRole: { id: string } | null }>(roleQuery, {
      id: nordicRole,
    });

    expect(own.data?.coreRole).toEqual({ id: acmeRole });
    expect(other.errors).toBeUndefined();
    expect(other.data?.coreRole).toBeNull();
  });
});
