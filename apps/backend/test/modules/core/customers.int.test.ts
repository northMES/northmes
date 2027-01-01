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
import { customerRegister } from '@northmes/core-contracts';
import {
  createTestApp,
  gqlClient,
  masterDataContract,
  type TestApp,
  useTestDatabase,
} from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { givenMasterDataPlace } from '../../fixtures/master-data-place.ts';

const listCustomers = `query {
  coreCustomers { totalCount edges { node { code name version } } }
}`;

interface Answer {
  readonly data?: Record<string, unknown> | null;
  readonly errors?: readonly { message: string; extensions?: Record<string, unknown> }[];
}

const principal = { type: 'user', id: 'e06-s07-customers' } as const;

describe('customers', () => {
  const db = useTestDatabase();
  let testApp: TestApp | undefined;

  masterDataContract(customerRegister, {
    story: 'E06-S07',
    given: () => givenMasterDataPlace(testApp, db.ownerUrl, 'core.customer:read'),
  });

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

  /** Writes a customer of `company` as nm_app, with the company's node as its scope. */
  function givenCustomer(company: string, code: string, name: string) {
    return db.command({ principal, scopes: [company], reason: 'E06-S07 fixture' }, (tx) =>
      tx.query(
        `insert into core.customer (scope_id, company_id, code, name) values ($1, $1, $2, $3)`,
        [company, code, name],
      ),
    );
  }

  /** A client of a user with every installed permission at the company's first plant. */
  async function plantUser(place: { plants: readonly string[] }) {
    const plant = place.plants[0] ?? '';
    return gqlClient(await app().getUrl(), { headers: await signInAt(app(), db.ownerUrl, plant) });
  }

  it('#69 only company grants allow writes, and archive keeps the number and old links', async () => {
    const place = await givenCompany(db.ownerUrl);
    const plant = await plantUser(place);
    const { authorization } = await signIn(app(), db.ownerUrl, [
      {
        scopeId: place.company,
        permissions: ['read', 'create', 'update', 'archive'].map(
          (action) => `core.customer:${action}`,
        ),
      },
    ]);
    const company = gqlClient(await app().getUrl(), {
      headers: { authorization, 'x-northmes-plant': place.slugs[0] ?? '' },
    });
    const id = randomUUID();
    const fields = { code: 'A-1', name: 'Pumps' };
    async function write(action: string, input: object, version: number) {
      const field = `core${action}Customer`;
      const send = (client: typeof plant): Promise<Answer> =>
        client.send(
          `mutation($input: Core${action}CustomerInput!) { ${field}(input:$input) { id version code name archivedAt } }`,
          { input },
        );
      expect((await send(plant)).errors?.[0]?.extensions).toMatchObject({
        errorCode: 'core.forbidden',
      });
      const saved = await send(company);
      expect(saved.errors).toBeUndefined();
      expect(saved.data?.[field]).toMatchObject({
        id,
        version,
        archivedAt: action === 'Archive' ? expect.any(String) : null,
      });
      return send;
    }
    await write('Create', { id, ...fields }, 1);
    const update = await write('Update', { id, ...fields, name: 'Valves', expectedVersion: 1 }, 2);
    expect((await update(company)).errors?.[0]?.extensions).toMatchObject({
      errorCode: 'core.version_conflict',
    });
    await write('Archive', { id, expectedVersion: 2 }, 3);
    const archivedEdit: Answer = await company.send(
      `mutation { coreUpdateCustomer(input:{id:"${id}",expectedVersion:3,code:"B-2",name:"Changed"}) {id} }`,
    );
    expect(archivedEdit.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.archived' });
    const other = await plantUser(await givenCompany(db.ownerUrl));
    expect(
      await other.send(
        `query { coreCustomer(id:"${id}") {id} coreCustomerByCode(code:"A-1") {id} }`,
      ),
    ).toMatchObject({
      errors: undefined,
      data: { coreCustomer: null, coreCustomerByCode: null },
    });
    expect(await plant.send(listCustomers)).toMatchObject({
      data: { coreCustomers: { totalCount: 0 } },
    });
    expect(
      await plant.send(
        `query { coreCustomers(includeArchived:true) {totalCount} coreCustomerByCode(code:"a-1"){id name} coreCustomer(id:"${id}") {version} }`,
      ),
    ).toMatchObject({
      data: {
        coreCustomers: { totalCount: 1 },
        coreCustomerByCode: { id, name: 'Valves' },
        coreCustomer: { version: 3 },
      },
    });
    const duplicate: Answer = await company.send(
      `mutation { coreCreateCustomer(input:{id:"${randomUUID()}",code:"a-1",name:"Taken"}) {id} }`,
    );
    expect(duplicate.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.code_taken' });
    await write('Restore', { id, expectedVersion: 3 }, 4);
    expect(await plant.send(listCustomers)).toMatchObject({
      data: { coreCustomers: { edges: [{ node: { name: 'Valves', version: 4 } }] } },
    });
  });

  it('#69 a customer lookup validates its IDs and cannot switch company at a plant', async () => {
    const place = await givenCompany(db.ownerUrl);
    const client = await plantUser(place);
    const id = randomUUID();
    const query = `query($id:ID!, $companyId:ID) { coreCustomer(id:$id,companyId:$companyId) {id} }`;
    for (const field of ['id', 'companyId']) {
      const bad = await client.send(query, { id, companyId: place.company, [field]: 'invalid' });
      expect(bad.errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
        errorCode: 'core.invalid_input',
        correlationId: expect.any(String),
        fieldErrors: [{ path: [field] }],
      });
    }
    const other = await client.send(query, { id, companyId: randomUUID() });
    expect(other.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
    const missing = await client.send(query, { id, companyId: place.company });
    expect(missing.errors).toBeUndefined();
    expect(missing.data).toEqual({ coreCustomer: null });
  });

  it('E06-S07 a customer has no address fields: it holds a number and a name, on the table and in the API', async () => {
    const columns = await queryAsCore<{ column_name: string }>(
      db.ownerUrl,
      `select column_name from information_schema.columns
        where table_schema = 'core' and table_name = 'customer' order by column_name`,
    );
    const answer: Answer = await (await plantUser(await givenCompany(db.ownerUrl))).send(
      `query {
        __type(name: "Customer") { fields { name } }
        create: __type(name: "CoreCreateCustomerInput") { inputFields { name } }
        update: __type(name: "CoreUpdateCustomerInput") { inputFields { name } }
      }`,
    );
    const type = answer.data?.__type as { fields: { name: string }[] } | null;
    const inputs = (key: string) =>
      (answer.data?.[key] as { inputFields: { name: string }[] } | undefined)?.inputFields
        .map((field) => field.name)
        .sort();
    expect(inputs('create')).toEqual(['code', 'companyId', 'id', 'name']);
    expect(inputs('update')).toEqual(['code', 'expectedVersion', 'id', 'name']);

    expect(columns.map(({ column_name }) => column_name)).toEqual([
      'archived_at',
      'code',
      'code_key',
      'company_id',
      'created_at',
      'id',
      'name',
      'scope_id',
      'scope_span',
      'translations',
      'updated_at',
      'version',
    ]);
    expect(type?.fields.map(({ name }) => name).sort()).toEqual([
      'archivedAt',
      'code',
      'id',
      'name',
      'updatedAt',
      'version',
    ]);
  });

  it('E06-S07 a customer number is unique per company, in any case, and another company may use it', async () => {
    const acme = await givenCompany(db.ownerUrl);
    const other = await givenCompany(db.ownerUrl);
    await givenCustomer(acme.company, 'C-100', 'Nordic Pumps');

    await expect(givenCustomer(acme.company, 'c-100', 'Another customer')).rejects.toMatchObject({
      code: '23505',
      constraint: 'customer_code_key',
    });
    await expect(givenCustomer(other.company, 'C-100', 'Baltic Valves')).resolves.toBeDefined();
  });

  it("E06-S07 a customer sits at its company's node, so a row at a plant's node is refused", async () => {
    const place = await givenCompany(db.ownerUrl);
    const plant = place.plants[0] ?? '';

    const atPlant = db.command(
      { principal, scopes: [place.company, plant], reason: 'E06-S07 probe' },
      (tx) =>
        tx.query(
          `insert into core.customer (scope_id, company_id, code, name)
           values ($1, $1, 'C-100', 'Nordic Pumps')`,
          [plant],
        ),
    );

    await expect(atPlant).rejects.toMatchObject({
      code: '23503',
      constraint: 'customer_company_fkey',
    });
  });

  it('E06-S07 coreCustomers searches number and name, and sorts by name', async () => {
    const place = await givenCompany(db.ownerUrl);
    await givenCustomer(place.company, 'C-100', 'Nordic Pumps');
    await givenCustomer(place.company, 'C-200', 'Lakeside Foundry');
    await givenCustomer(place.company, 'P-300', 'Baltic Valves');
    const client = await plantUser(place);
    const codes = async (args: string) => {
      const answer: Answer = await client.send(
        `query { coreCustomers(${args}) { edges { node { code } } } }`,
      );
      const page = answer.data?.coreCustomers as { edges: { node: { code: string } }[] };
      return page.edges.map(({ node }) => node.code);
    };

    expect(await codes('search: "pumps"')).toEqual(['C-100']);
    expect(await codes('search: "p-3"')).toEqual(['P-300']);
    expect(await codes('orderBy: [{ field: NAME }]')).toEqual(['P-300', 'C-200', 'C-100']);
  });

  it("E06-S07 a plant lists its company's customers by number", async () => {
    const place = await givenCompany(db.ownerUrl);
    await givenCustomer(place.company, 'C-200', 'Lakeside Foundry');
    await givenCustomer(place.company, 'C-100', 'Nordic Pumps');

    const listed: Answer = await (await plantUser(place)).send(listCustomers);

    expect(listed.errors).toBeUndefined();
    expect(listed.data?.coreCustomers).toEqual({
      totalCount: 2,
      edges: [
        { node: { code: 'C-100', name: 'Nordic Pumps', version: 1 } },
        { node: { code: 'C-200', name: 'Lakeside Foundry', version: 1 } },
      ],
    });
  });

  it('E06-S07 a user without core.customer:read gets FORBIDDEN with core.forbidden from coreCustomers, and no customer', async () => {
    const place = await givenCompany(db.ownerUrl);
    await givenCustomer(place.company, 'C-100', 'Nordic Pumps');
    const { authorization } = await signIn(app(), db.ownerUrl, [
      { scopeId: place.plants[0] ?? '', permissions: ['core.article:read'] },
    ]);
    const reader = gqlClient(await app().getUrl(), {
      headers: { authorization, 'x-northmes-plant': place.slugs[0] ?? '' },
    });

    const listed: Answer = await reader.send(listCustomers);

    expect(listed.data).toBeNull();
    expect(listed.errors?.[0]?.extensions).toMatchObject({
      code: 'FORBIDDEN',
      errorCode: 'core.forbidden',
    });
    for (const field of [
      `coreCustomer(id:"${randomUUID()}")`,
      'coreCustomerByCode(code:"C-100")',
    ]) {
      const denied: Answer = await reader.send(`query { ${field} { name } }`);
      expect(denied.errors?.[0]?.extensions).toMatchObject({ errorCode: 'core.forbidden' });
    }
  });

  it("E06-S07 another company's customers are hidden, from the list and from nm_app's reads", async () => {
    const acme = await givenCompany(db.ownerUrl);
    const other = await givenCompany(db.ownerUrl);
    await givenCustomer(acme.company, 'C-100', 'Nordic Pumps');
    await givenCustomer(other.company, 'C-900', 'Baltic Valves');

    const listed: Answer = await (await plantUser(acme)).send(listCustomers);
    const read = await db.command(
      { principal, scopes: [acme.company, acme.plants[0] ?? ''], reason: 'E06-S07 probe' },
      async (tx) => (await tx.query('select code from core.customer order by code')).rows,
    );

    expect(listed.data?.coreCustomers).toEqual({
      totalCount: 1,
      edges: [{ node: { code: 'C-100', name: 'Nordic Pumps', version: 1 } }],
    });
    expect(read).toEqual([{ code: 'C-100' }]);
  });
});
