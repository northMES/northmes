// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUID } from 'node:crypto';
import {
  givenArticle,
  hostFactory,
  queryAsCore,
  signIn,
  statementsDuring,
} from '@northmes/backend/testing';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { createTestApp, gqlClient, type TestApp, useTestDatabase } from '@northmes/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toolsForPlanning } from '../../../src/modules/core/public-api.ts';
import { runAs } from '../../../src/principal.ts';
import { givenMasterDataPlace } from '../../fixtures/master-data-place.ts';

const create = `mutation ($input: CoreCreateRoutingOperationInput!) {
  coreCreateRoutingOperation(input: $input) { id version }
}`;
const read = `query ($articleId: ID!) {
  coreRoutingOperations(articleId: $articleId) { edges { node {
    id version operationNumber name cycleTimeS: cycleTime cycleTime: cycleTimeEntry { value unit }
    retoolTimeS: retoolTime fixedTimeS: fixedTime leadTimeS: leadTime oeeTargetRatio piecesPerCycle cyclesPerPiece sendAheadQuantity
  } } }
}`;
const update = `mutation ($input: CoreUpdateRoutingOperationInput!) {
  coreUpdateRoutingOperation(input: $input) { id version cycleTimeS: cycleTime piecesPerCycle leadTimeS: leadTime oeeTargetRatio }
}`;

describe('company routing operations', () => {
  const db = useTestDatabase();
  let app: TestApp | undefined;
  beforeAll(async () => {
    app = await createTestApp({ modules: ['core'], hostFactory, database: db });
    await app.app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app?.app.close();
  });

  async function setup(shared = false) {
    const place = await givenMasterDataPlace(app, db.ownerUrl, 'core.routing:read');
    const articleId = await givenArticle(db.ownerUrl, {
      code: 'BOARD',
      name: 'Board',
      plants: shared ? [place.plantA, place.plantB] : [place.plantA],
    });
    const input = {
      id: randomUUID(),
      articleId,
      operationNumber: 10,
      name: 'Saw',
      cycleTime: { value: 420, unit: 'PIECES_PER_HOUR' },
    };
    return { ...place, input };
  }

  it('#68 refuses register and exact lookup to an article reader without routing access', async () => {
    const { readerA } = await givenMasterDataPlace(app, db.ownerUrl, 'core.article:read');
    const query = `query ($number: String) {
      coreRoutings(articleNumber: $number) { edges { node { operationCount } } }
    }`;
    for (const variables of [{}, { number: 'BOARD' }]) {
      expect(await readerA.send(query, variables)).toMatchObject({
        errors: [{ extensions: { code: 'FORBIDDEN' } }],
      });
    }
  });

  it('filters empty routings before paging stock order articles', async () => {
    const { companyAdmin, plantA, input } = await setup();
    const empty = await givenArticle(db.ownerUrl, { code: 'AXLE', name: 'Axle', plants: [plantA] });
    await queryAsCore(
      db.ownerUrl,
      `insert into core.routing(scope_id,article_id,article_edit_scope_id)
      select company_id,$2,id from core.plant where id=$1`,
      [plantA, empty],
    );
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { id: input.id } },
    });
    const page = `query ($required:Boolean) {
      coreRoutings(first:1,withOperations:$required) { edges {node {articleNumber}} }
    }`;
    for (const [required, articleNumber] of [
      [false, 'AXLE'],
      [true, 'BOARD'],
    ] as const) {
      expect(await companyAdmin.send(page, { required })).toMatchObject({
        data: { coreRoutings: { edges: [{ node: { articleNumber } }] } },
      });
    }
  });

  it('#68 pages assigned routings and counts operations without reading each article separately', async () => {
    const { companyAdmin, plantAdminB, readerA, plantA, input } = await setup();
    const page = `query ($after:String,$first:Int,$number:String) {
      coreRoutings(first:$first,after:$after,articleNumber:$number) {
        edges { cursor node { articleNumber articleName articleId operationCount } }
      }
    }`;
    expect(await readerA.send(page)).toMatchObject({
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
    const articleId = await givenArticle(db.ownerUrl, {
      code: 'AXLE',
      name: 'Axle',
      plants: [plantA],
    });
    for (const operation of [
      input,
      { ...input, id: randomUUID(), articleId },
      { ...input, id: randomUUID(), operationNumber: 20 },
    ]) {
      expect(await companyAdmin.send(create, { input: operation })).toMatchObject({
        data: { coreCreateRoutingOperation: { id: operation.id } },
      });
    }
    expect(await plantAdminB.send(page)).toMatchObject({ data: { coreRoutings: { edges: [] } } });
    if (!app) throw new Error('Missing app');
    const { result, statements } = await statementsDuring(app.app, () => companyAdmin.send(page));
    const axle = {
      node: { articleId, articleNumber: 'AXLE', articleName: 'Axle', operationCount: 1 },
    };
    const board = {
      node: {
        articleId: input.articleId,
        articleNumber: 'BOARD',
        articleName: 'Board',
        operationCount: 2,
      },
    };
    expect(result).toMatchObject({ data: { coreRoutings: { edges: [axle, board] } } });
    expect(statements.filter((s) => s.includes('routing_operation'))).toHaveLength(1);
    const first = await companyAdmin.send<{ coreRoutings: { edges: { cursor: string }[] } }>(page, {
      first: 1,
    });
    expect(first).toMatchObject({ data: { coreRoutings: { edges: [axle] } } });
    expect(
      await companyAdmin.send(page, { after: first.data?.coreRoutings.edges[0]?.cursor }),
    ).toMatchObject({ data: { coreRoutings: { edges: [board] } } });
    expect(await companyAdmin.send(page, { number: 'BOARD' })).toMatchObject({
      data: { coreRoutings: { edges: [board] } },
    });
  });

  it('E06-S06 keeps shared tool assignments local and refuses sibling tools and unauthorized access', async () => {
    const { companyAdmin, plantAdminA, plantAdminB, plantA, input } = await setup(true);
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { id: input.id } },
    });
    const make = `mutation($input:CoreCreateToolInput!){coreCreateTool(input:$input){id}}`;
    const toolId = randomUUID();
    const sibling = randomUUID();
    for (const [client, id, scope] of [
      [companyAdmin, toolId, 'company'],
      [plantAdminB, sibling, 'plant'],
    ] as const) {
      expect(
        await client.send(make, { input: { id, code: scope, name: 'Die', scope } }),
      ).toMatchObject({ data: { coreCreateTool: { id } } });
    }
    const add = `mutation($input:CoreAddOperationToolInput!){coreAddOperationTool(input:$input){id version}}`;
    const list = `query($toolId:ID){coreOperationTools(toolId:$toolId){edges{node{articleNumber operationNumber piecesPerCycle archived}}}}`;
    const link = { id: randomUUID(), routingOperationId: input.id, toolId, piecesPerCycle: '8' };
    expect(await plantAdminA.send(add, { input: link })).toMatchObject({
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
    expect(await companyAdmin.send(add, { input: { ...link, toolId: sibling } })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.crossScopeReference' } }],
    });
    expect(await companyAdmin.send(add, { input: { ...link, piecesPerCycle: '0' } })).toMatchObject(
      { errors: [{ extensions: { code: 'BAD_USER_INPUT' } }] },
    );
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      data: { coreAddOperationTool: { id: link.id, version: 1 } },
    });
    expect(await companyAdmin.send(add, { input: { ...link, id: randomUUID() } })).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT' } }],
    });
    const reads = ['core.tool:read', 'core.article:read', 'core.routing:read'];
    for (const missing of reads) {
      const client = await plantReader(
        plantA,
        reads.filter((key) => key !== missing),
      );
      expect(await client.send(list, { toolId })).toMatchObject({
        errors: [{ extensions: { errorCode: 'core.forbidden' } }],
      });
    }
    expect(await plantAdminB.send(list, { toolId })).toMatchObject({
      data: { coreOperationTools: { edges: [] } },
    });
    expect(await plantAdminA.send(list, { toolId })).toMatchObject({
      data: {
        coreOperationTools: {
          edges: [
            {
              node: {
                articleNumber: 'BOARD',
                operationNumber: 10,
                piecesPerCycle: '8.000000',
                archived: false,
              },
            },
          ],
        },
      },
    });
    expect(
      await companyAdmin.send(
        `mutation ($input:CoreSetArticlePlantsInput!){
      coreSetArticlePlants(input:$input){allPlants}
    }`,
        { input: { id: input.articleId, expectedVersion: 1, allPlants: false, plants: [] } },
      ),
    ).toMatchObject({ data: { coreSetArticlePlants: { allPlants: false } } });
    expect(await companyAdmin.send(list, { toolId })).toMatchObject({
      data: { coreOperationTools: { edges: [] } },
    });
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      errors: [{ extensions: { code: 'NOT_FOUND' } }],
    });
  });

  it('ADR0006 reserves removed assignment ids and isolates a replacement from stale commands', async () => {
    const { companyAdmin, input } = await setup();
    const toolId = randomUUID();
    const id = randomUUID();
    const replacement = randomUUID();
    const add = `mutation($input:CoreAddOperationToolInput!){coreAddOperationTool(input:$input){id version}}`;
    const remove = `mutation($input:CoreRemoveOperationToolInput!){coreRemoveOperationTool(input:$input){id}}`;
    const edit = `mutation($input:CoreUpdateOperationToolInput!){coreUpdateOperationTool(input:$input){version}}`;
    const list = `query($toolId:ID!){coreOperationTools(toolId:$toolId){edges{node{id version piecesPerCycle}}}}`;
    const link = { id, toolId, routingOperationId: input.id };
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { id: input.id } },
    });
    expect(
      await companyAdmin.send(
        `mutation($input:CoreCreateToolInput!){coreCreateTool(input:$input){id}}`,
        { input: { id: toolId, code: 'D', name: 'Die', scope: 'plant' } },
      ),
    ).toMatchObject({ data: { coreCreateTool: { id: toolId } } });
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      data: { coreAddOperationTool: { id, version: 1 } },
    });
    const stale = { input: { id, expectedVersion: 1 } };
    expect(await companyAdmin.send(remove, stale)).toMatchObject({
      data: { coreRemoveOperationTool: { id } },
    });
    expect(await companyAdmin.send(list, { toolId })).toMatchObject({
      data: { coreOperationTools: { edges: [] } },
    });
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT' } }],
    });
    expect(
      await companyAdmin.send(add, { input: { ...link, id: replacement, piecesPerCycle: '5' } }),
    ).toMatchObject({ data: { coreAddOperationTool: { id: replacement, version: 1 } } });
    for (const command of [edit, remove]) {
      expect(await companyAdmin.send(command, stale)).toMatchObject({
        errors: [{ extensions: { code: 'NOT_FOUND' } }],
      });
    }
    expect(await companyAdmin.send(list, { toolId })).toMatchObject({
      data: {
        coreOperationTools: {
          edges: [{ node: { id: replacement, version: 1, piecesPerCycle: '5.000000' } }],
        },
      },
    });
  });

  function planningChoices(plantA: string, company: string, operationId: string) {
    if (!app) throw new Error('Missing app');
    const scoped = app.app.get<ScopedDatabase<unknown>>(DATABASE);
    return (limit?: number) =>
      runAs(
        {
          userId: randomUUID(),
          plantId: plantA,
          readScopes: [company, plantA],
          writeScopes: [],
          scopes: new Map(),
        },
        () => scoped.transaction((tx) => toolsForPlanning(tx, plantA, [operationId], limit)),
      );
  }

  it('E06-S06 bounds active planning choices in tool code order', async () => {
    const { companyAdmin, plantA, company, input } = await setup();
    const choices = planningChoices(plantA, company, input.id);
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { id: input.id } },
    });
    const first = randomUUID();
    const last = randomUUID();
    for (const [toolId, code] of [
      [last, 'Z'],
      [first, 'A'],
    ] as const) {
      expect(
        await companyAdmin.send(
          `mutation($input:CoreCreateToolInput!){coreCreateTool(input:$input){id}}`,
          { input: { id: toolId, code, name: 'Die', scope: 'plant' } },
        ),
      ).toMatchObject({ data: { coreCreateTool: { id: toolId } } });
      expect(
        await companyAdmin.send(
          `mutation($input:CoreAddOperationToolInput!){coreAddOperationTool(input:$input){toolId}}`,
          { input: { id: randomUUID(), routingOperationId: input.id, toolId } },
        ),
      ).toMatchObject({ data: { coreAddOperationTool: { toolId } } });
    }
    expect(await choices()).toMatchObject([{ toolId: first }, { toolId: last }]);
    expect(await choices(1)).toMatchObject([{ toolId: first }]);
    expect(await choices(0)).toEqual([]);
  });

  it('E06-S06 keeps the tool assignment creator and records each editor and remover', async () => {
    const { companyAdmin, plantA, company, input } = await setup();
    if (!app) throw new Error('Missing app');
    const host = app.app;
    const id = randomUUID();
    const toolId = randomUUID();
    const readScope = {
      principal: { type: 'system', id: 'test' } as const,
      scopes: [plantA, company],
      writeScopes: [],
      reason: 'Read tool assignment provenance',
    };
    const slug = await db.command(
      readScope,
      async (tx) =>
        (await tx.query<{ slug: string }>('select slug from core.plant where id = $1', [plantA]))
          .rows[0]?.slug,
    );
    if (!slug) throw new Error('Missing plant');
    async function manager() {
      const { userId, authorization } = await signIn(host, db.ownerUrl, [
        {
          scopeId: company,
          permissions: [
            'core.routing:manage',
            'core.routing:read',
            'core.tool:read',
            'core.article:read',
          ],
        },
      ]);
      return {
        userId,
        client: gqlClient(await host.getUrl(), {
          headers: { authorization, 'x-northmes-plant': slug },
        }),
      };
    }
    const provenance = () =>
      db.command(
        readScope,
        async (tx) =>
          (
            await tx.query('select created_by, updated_by from core.operation_tool where id = $1', [
              id,
            ])
          ).rows[0],
      );
    const creator = await manager();
    const editor = await manager();
    const remover = await manager();
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { id: input.id } },
    });
    expect(
      await companyAdmin.send(
        `mutation($input:CoreCreateToolInput!){coreCreateTool(input:$input){id}}`,
        { input: { id: toolId, code: 'T8', name: 'Die', scope: 'plant' } },
      ),
    ).toMatchObject({ data: { coreCreateTool: { id: toolId } } });
    expect(
      await creator.client.send(
        `mutation($input:CoreAddOperationToolInput!){coreAddOperationTool(input:$input){id}}`,
        { input: { id, toolId, routingOperationId: input.id } },
      ),
    ).toMatchObject({ data: { coreAddOperationTool: { id } } });
    expect(await provenance()).toEqual({ created_by: creator.userId, updated_by: creator.userId });
    expect(
      await editor.client.send(
        `mutation($input:CoreUpdateOperationToolInput!){coreUpdateOperationTool(input:$input){id}}`,
        { input: { id, expectedVersion: 1, piecesPerCycle: '7.25' } },
      ),
    ).toMatchObject({ data: { coreUpdateOperationTool: { id } } });
    expect(await provenance()).toEqual({ created_by: creator.userId, updated_by: editor.userId });
    expect(
      await remover.client.send(
        `mutation($input:CoreRemoveOperationToolInput!){coreRemoveOperationTool(input:$input){id}}`,
        { input: { id, expectedVersion: 2 } },
      ),
    ).toMatchObject({ data: { coreRemoveOperationTool: { id } } });
    expect(await provenance()).toEqual({ created_by: creator.userId, updated_by: remover.userId });
  });

  it('E06-S06 versions tool overrides and allows removal after archive', async () => {
    const { companyAdmin, plantAdminA, plantAdminB, input, plantA, company } = await setup(true);
    const choices = planningChoices(plantA, company, input.id);
    const toolId = randomUUID();
    const id = randomUUID();
    const add = `mutation($input:CoreAddOperationToolInput!){coreAddOperationTool(input:$input){piecesPerCycle}}`;
    const edit = `mutation($input:CoreUpdateOperationToolInput!){coreUpdateOperationTool(input:$input){version piecesPerCycle}}`;
    const remove = `mutation($input:CoreRemoveOperationToolInput!){coreRemoveOperationTool(input:$input){id}}`;
    const list = `query($articleId:ID){coreOperationTools(articleId:$articleId){edges{node{archived piecesPerCycle}}}}`;
    const link = { id, toolId, routingOperationId: input.id };
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { id: input.id } },
    });
    expect(
      await plantAdminA.send(
        `mutation($input:CoreCreateToolInput!){coreCreateTool(input:$input){id}}`,
        { input: { id: toolId, code: 'T8', name: 'Die', scope: 'plant' } },
      ),
    ).toMatchObject({ data: { coreCreateTool: { id: toolId } } });
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      data: { coreAddOperationTool: { piecesPerCycle: null } },
    });
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      data: { coreAddOperationTool: { piecesPerCycle: null } },
    });
    for (const command of [edit, remove]) {
      expect(await plantAdminA.send(command, { input: { id, expectedVersion: 1 } })).toMatchObject({
        errors: [{ extensions: { errorCode: 'core.forbidden' } }],
      });
      expect(await plantAdminB.send(command, { input: { id, expectedVersion: 1 } })).toMatchObject({
        errors: [{ extensions: { code: 'NOT_FOUND' } }],
      });
    }
    expect(
      await companyAdmin.send(edit, { input: { id, expectedVersion: 1, piecesPerCycle: '7.25' } }),
    ).toMatchObject({
      data: { coreUpdateOperationTool: { version: 2, piecesPerCycle: '7.250000' } },
    });
    expect(await choices()).toEqual([
      { routingOperationId: input.id, toolId, code: 'T8', name: 'Die', piecesPerCycle: '7.250000' },
    ]);
    expect(await companyAdmin.send(remove, { input: { id, expectedVersion: 1 } })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.version_conflict' } }],
    });
    expect(await companyAdmin.send(edit, { input: { id, expectedVersion: 2 } })).toMatchObject({
      data: { coreUpdateOperationTool: { version: 3, piecesPerCycle: null } },
    });
    expect(
      await plantAdminA.send(
        `mutation($input:CoreArchiveToolInput!){coreArchiveTool(input:$input){id}}`,
        { input: { id: toolId, expectedVersion: 1 } },
      ),
    ).toMatchObject({ data: { coreArchiveTool: { id: toolId } } });
    expect(await choices()).toEqual([]);
    expect(
      await companyAdmin.send(edit, { input: { id, expectedVersion: 3, piecesPerCycle: '1' } }),
    ).toMatchObject({ errors: [{ extensions: { code: 'BAD_USER_INPUT' } }] });
    expect(await companyAdmin.send(list, { articleId: input.articleId })).toMatchObject({
      data: { coreOperationTools: { edges: [{ node: { archived: true, piecesPerCycle: null } }] } },
    });
    expect(await companyAdmin.send(remove, { input: { id, expectedVersion: 3 } })).toMatchObject({
      data: { coreRemoveOperationTool: { id } },
    });
    const events = await db.command(
      { principal: { type: 'system', id: 'fixture' }, scopes: [plantA], reason: 'tool changes' },
      (tx) =>
        tx.query(
          `select entity_version::int as version, data from core.event
         where scope_id=$1 and entity_id=$2 and event='core.operation_tool.changed' order by seq`,
          [plantA, id],
        ),
    );
    expect(events.rows).toEqual([1, 2, 3, 4].map((version) => ({ version, data: {} })));
    expect(await companyAdmin.send(add, { input: link })).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.crossScopeReference' } }],
    });
    expect(await companyAdmin.send(list, { articleId: input.articleId })).toMatchObject({
      data: { coreOperationTools: { edges: [] } },
    });
  });

  it('refuses a plant admin changing a company routing', async () => {
    const { plantAdminA, input } = await setup();
    expect(await plantAdminA.send(create, { input })).toMatchObject({
      errors: [{ extensions: { code: 'FORBIDDEN' } }],
    });
  });

  it('prevents edits and imports from reinterpreting a send-ahead quantity in another unit', async () => {
    const { companyAdmin, input } = await setup();
    const edit = `mutation ($input:CoreUpdateArticleInput!) { coreUpdateArticle(input:$input){ stockUnit version } }`;
    const upsert = `mutation ($input:CoreUpsertArticleInput!) { coreUpsertArticle(input:$input){ stockUnit version } }`;
    const article = {
      id: input.articleId,
      code: 'BOARD',
      name: 'Board',
      stockUnit: 'METRE',
      expectedVersion: 1,
    };
    expect(
      await companyAdmin.send(create, { input: { ...input, sendAheadQuantity: '0.000001' } }),
    ).toMatchObject({
      data: { coreCreateRoutingOperation: { version: 1 } },
    });
    for (const [mutation, fields] of [
      [edit, article],
      [upsert, { ...article, source: 'Pyramid' }],
    ] as const) {
      expect(await companyAdmin.send(mutation, { input: fields })).toMatchObject({
        errors: [{ extensions: { errorCode: 'core.stock_unit_in_use' } }],
      });
    }
    expect(
      await companyAdmin.send(update, {
        input: {
          id: input.id,
          expectedVersion: 1,
          cycleTime: input.cycleTime,
          sendAheadQuantity: '0',
        },
      }),
    ).toMatchObject({
      data: { coreUpdateRoutingOperation: { version: 2 } },
    });
    expect(await companyAdmin.send(edit, { input: article })).toMatchObject({
      data: { coreUpdateArticle: { stockUnit: 'METRE', version: 2 } },
    });
  });

  it('keeps entered durations and reads each metric in the requested unit', async () => {
    const { companyAdmin, input } = await setup();
    const retoolTime = { value: 0.5, unit: 'HOUR' };
    const fixedTime = { value: 2.5, unit: 'MINUTE' };
    const leadTime = { value: 10, unit: 'SECOND' };
    const mutation = `mutation ($input:CoreCreateRoutingOperationInput!) {
      coreCreateRoutingOperation(input:$input) {
        cycleTime(unit:PIECES_PER_MINUTE) retoolTime(unit:MINUTE) fixedTime leadTime
        retoolTimeEntry {value unit} fixedTimeEntry {value unit} leadTimeEntry {value unit}
      }
    }`;
    expect(
      await companyAdmin.send(mutation, { input: { ...input, retoolTime, fixedTime, leadTime } }),
    ).toEqual({
      status: 200,
      data: {
        coreCreateRoutingOperation: {
          cycleTime: 7,
          retoolTime: 30,
          fixedTime: 150,
          leadTime: 10,
          retoolTimeEntry: retoolTime,
          fixedTimeEntry: fixedTime,
          leadTimeEntry: leadTime,
        },
      },
    });
  });

  it('pages in operation number order without dropping later operations', async () => {
    const { companyAdmin, input } = await setup();
    for (const operationNumber of [20, 10]) {
      expect(
        await companyAdmin.send(create, { input: { ...input, id: randomUUID(), operationNumber } }),
      ).toMatchObject({
        data: { coreCreateRoutingOperation: { version: 1 } },
      });
    }
    const page = `query ($article:ID!,$after:String) {
      coreRoutingOperations(articleId:$article,first:1,after:$after) {
        totalCount edges { cursor node { operationNumber } }
      }
    }`;
    const first = await companyAdmin.send<{
      coreRoutingOperations: { edges: { cursor: string }[] };
    }>(page, { article: input.articleId });
    expect(first).toMatchObject({
      data: {
        coreRoutingOperations: { totalCount: 2, edges: [{ node: { operationNumber: 10 } }] },
      },
    });
    const after = first.data?.coreRoutingOperations.edges[0]?.cursor;
    expect(await companyAdmin.send(page, { article: input.articleId, after })).toMatchObject({
      data: { coreRoutingOperations: { edges: [{ node: { operationNumber: 20 } }] } },
    });
  });

  async function equipmentSetup() {
    const place = await setup(true);
    const { companyAdmin, plantAdminA, input } = place;
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { version: 1 } },
    });
    async function machine(client: typeof plantAdminA, code = 'S1') {
      const groupId = randomUUID();
      const id = randomUUID();
      expect(
        await client.send(
          `mutation ($input: CoreCreateEquipmentGroupInput!) {
        coreCreateEquipmentGroup(input: $input) { id }
      }`,
          { input: { id: groupId, code: `SAW-${code}`, name: 'Saws', scope: 'plant' } },
        ),
      ).toMatchObject({ data: { coreCreateEquipmentGroup: { id: groupId } } });
      expect(
        await client.send(
          `mutation ($input: CoreCreateEquipmentInput!) {
        coreCreateEquipment(input: $input) { id }
      }`,
          { input: { id, code, name: `Saw ${code}`, groupId } },
        ),
      ).toMatchObject({ data: { coreCreateEquipment: { id } } });
      return id;
    }
    const add = `mutation ($input: CoreAddOperationEquipmentInput!) {
      coreAddOperationEquipment(input:$input) { id version }
    }`;
    const assignment = { id: randomUUID(), routingOperationId: input.id, isDefault: true };
    const machines = `query ($id:ID!) {
      coreOperationEquipment(routingOperationId:$id) { edges { node {
        equipmentId isDefault cycleTime cycleTimeEntry {value unit}
        cycleTimeEntryValue cycleTimeEntryUnit
        retoolTime retoolTimeEntry {value unit} piecesPerCycle
      } } }
    }`;
    const local = await machine(plantAdminA);
    return { ...place, local, add, machines, assignment, machine };
  }

  it('limits assignments to the plant even when two plants share the routing', async () => {
    const { plantAdminA, plantAdminB, machine, assignment, local, add, machines, input } =
      await equipmentSetup();
    const foreign = await machine(plantAdminB);
    expect(
      await plantAdminA.send(add, { input: { ...assignment, equipmentId: foreign } }),
    ).toMatchObject({
      errors: [{ extensions: { errorCode: 'core.crossScopeReference' } }],
    });
    expect(
      await plantAdminA.send(add, { input: { ...assignment, equipmentId: local } }),
    ).toMatchObject({
      data: { coreAddOperationEquipment: { id: assignment.id } },
    });
    expect(await plantAdminB.send(read, { articleId: input.articleId })).toMatchObject({
      data: { coreRoutingOperations: { edges: [{ node: { id: input.id } }] } },
    });
    expect(await plantAdminB.send(machines, { id: input.id })).toEqual({
      status: 200,
      data: { coreOperationEquipment: { edges: [] } },
    });
  });

  async function plantReader(plantA: string, permissions: string[]) {
    if (!app) throw new Error('Test app not started');
    const { app: host } = app;
    const [plant] = await queryAsCore<{ slug: string }>(
      db.ownerUrl,
      'select slug from core.plant where id = $1',
      [plantA],
    );
    if (!plant) throw new Error('Missing plant');
    const { authorization } = await signIn(host, db.ownerUrl, [{ scopeId: plantA, permissions }]);
    return gqlClient(await host.getUrl(), {
      headers: { authorization, 'x-northmes-plant': plant.slug },
    });
  }
  it('lists only local machine operations and requires all three reads', async () => {
    const { plantA, plantAdminA, plantAdminB, assignment, local, add, machine } =
      await equipmentSetup();
    const query = `query($id:ID!){coreMachineOperations(equipmentId:$id, first:1){
      edges{node{equipmentId articleNumber operationNumber name isDefault}}
    }}`;
    const counts = `{coreEquipmentList { edges { node {code allowedOperationCount} } }}`;
    const permissions = ['core.routing:read', 'core.article:read', 'core.equipment:read'];
    for (const missing of permissions) {
      const reader = await plantReader(
        plantA,
        permissions.filter((p) => p !== missing),
      );
      expect(await reader.send(query, { id: local })).toMatchObject({
        errors: [{ extensions: { errorCode: 'core.forbidden' } }],
      });
      if (missing !== 'core.equipment:read')
        expect(await reader.send(counts)).toMatchObject({
          data: { coreEquipmentList: { edges: [{ node: { allowedOperationCount: null } }] } },
        });
    }
    expect(
      await plantAdminA.send(add, { input: { ...assignment, equipmentId: local } }),
    ).toMatchObject({ data: { coreAddOperationEquipment: { id: assignment.id } } });
    const expected = {
      data: {
        coreMachineOperations: {
          edges: [
            {
              node: {
                equipmentId: local,
                articleNumber: 'BOARD',
                operationNumber: 10,
                name: 'Saw',
                isDefault: true,
              },
            },
          ],
        },
      },
    };
    expect(await plantAdminA.send(query, { id: local })).toMatchObject(expected);
    const empty = { data: { coreMachineOperations: { edges: [] } } };
    expect(await plantAdminA.send(query, { id: await machine(plantAdminA, 'S2') })).toMatchObject(
      empty,
    );
    expect(await plantAdminB.send(query, { id: local })).toMatchObject(empty);
    expect(await plantAdminA.send(counts)).toMatchObject({
      data: {
        coreEquipmentList: {
          edges: [
            { node: { code: 'S1', allowedOperationCount: 1 } },
            { node: { code: 'S2', allowedOperationCount: 0 } },
          ],
        },
      },
    });
  });

  it('requires both reads to see overrides and a separate grant to assign a machine', async () => {
    const { plantA, plantAdminA, plantAdminB, readerA, assignment, local, add, machines, input } =
      await equipmentSetup();
    const reader = (permissions: string[]) => plantReader(plantA, permissions);
    const readOnly = await reader(['core.routing:read', 'core.equipment:read']);
    const denied = { errors: [{ extensions: { code: 'FORBIDDEN' } }] };
    expect(
      await readOnly.send(add, { input: { ...assignment, equipmentId: local } }),
    ).toMatchObject(denied);
    expect(
      await plantAdminA.send(add, {
        input: {
          ...assignment,
          equipmentId: local,
          piecesPerCycle: '2',
          retoolTime: { value: 2, unit: 'MINUTE' },
        },
      }),
    ).toMatchObject({
      data: { coreAddOperationEquipment: { id: assignment.id, version: 1 } },
    });
    const assignments = `query ($article:ID!){coreRoutingEquipment(articleId:$article){edges{node{routingOperationId machineCode machineName}}}}`;
    const variables = { article: input.articleId };
    for (const client of [readerA, await reader(['core.equipment:read'])]) {
      expect(await client.send(machines, { id: input.id })).toMatchObject(denied);
      expect(await client.send(assignments, variables)).toMatchObject(denied);
    }
    expect(await plantAdminA.send(assignments, variables)).toMatchObject({
      data: {
        coreRoutingEquipment: {
          edges: [
            { node: { routingOperationId: input.id, machineCode: 'S1', machineName: 'Saw S1' } },
          ],
        },
      },
    });
    expect(await plantAdminB.send(assignments, variables)).toMatchObject({
      data: { coreRoutingEquipment: { edges: [] } },
    });
    expect(await readOnly.send(machines, { id: input.id })).toEqual({
      status: 200,
      data: {
        coreOperationEquipment: {
          edges: [
            {
              node: {
                equipmentId: local,
                isDefault: true,
                cycleTime: null,
                cycleTimeEntry: null,
                cycleTimeEntryValue: null,
                cycleTimeEntryUnit: null,
                retoolTime: 120,
                retoolTimeEntry: { value: 2, unit: 'MINUTE' },
                piecesPerCycle: '2.000000',
              },
            },
          ],
        },
      },
    });
  });

  it('replaces an archived default without losing either machine’s rate overrides on restore', async () => {
    const { plantAdminA, machine, assignment, local, add, machines, input } =
      await equipmentSetup();
    expect(
      await plantAdminA.send(add, {
        input: { ...assignment, equipmentId: local, retoolTime: { value: 2, unit: 'MINUTE' } },
      }),
    ).toMatchObject({
      data: { coreAddOperationEquipment: { id: assignment.id } },
    });
    const replacement = {
      ...assignment,
      id: randomUUID(),
      equipmentId: await machine(plantAdminA, 'S2'),
      cycleTime: { value: 420, unit: 'PIECES_PER_HOUR' },
      retoolTime: { value: 0, unit: 'SECOND' },
    };
    expect((await plantAdminA.send(add, { input: replacement })).errors).toHaveLength(1);
    const archive = `mutation($input:CoreArchiveEquipmentInput!){coreArchiveEquipment(input:$input){id}}`;
    const restore = `mutation($input:CoreRestoreEquipmentInput!){coreRestoreEquipment(input:$input){id}}`;
    expect(
      (await plantAdminA.send(archive, { input: { id: local, expectedVersion: 1 } })).errors,
    ).toBeUndefined();
    expect(await plantAdminA.send(add, { input: replacement })).toMatchObject({
      data: { coreAddOperationEquipment: { id: replacement.id } },
    });
    expect(
      (await plantAdminA.send(restore, { input: { id: local, expectedVersion: 2 } })).errors,
    ).toBeUndefined();
    const reverse = `query($id:ID!){
      coreMachineOperations(equipmentId:$id){
        totalCount edges{node{id routingOperationId isDefault}}
      }
    }`;
    for (const [id, assignmentId, isDefault] of [
      [local, assignment.id, false],
      [replacement.equipmentId, replacement.id, true],
    ] as const) {
      expect(await plantAdminA.send(reverse, { id })).toMatchObject({
        data: {
          coreMachineOperations: {
            totalCount: 1,
            edges: [{ node: { id: assignmentId, routingOperationId: input.id, isDefault } }],
          },
        },
      });
    }
    expect(await plantAdminA.send(machines, { id: input.id })).toMatchObject({
      data: {
        coreOperationEquipment: {
          edges: [
            { node: { equipmentId: local, isDefault: false, retoolTime: 120 } },
            {
              node: {
                equipmentId: replacement.equipmentId,
                isDefault: true,
                cycleTime: 3600 / 420,
                cycleTimeEntry: replacement.cycleTime,
                cycleTimeEntryValue: 420,
                cycleTimeEntryUnit: 'PIECES_PER_HOUR',
                retoolTime: 0,
                retoolTimeEntry: replacement.retoolTime,
              },
            },
          ],
        },
      },
    });
  });

  it('keeps entered rates and returns operations only where the article is assigned', async () => {
    const { companyAdmin, readerA, plantAdminB, input } = await setup();
    const variables = { articleId: input.articleId };
    const empty = { status: 200, data: { coreRoutingOperations: { edges: [] } } };
    expect(await readerA.send(read, variables)).toEqual(empty);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await companyAdmin.send(create, { input })).toEqual({
        status: 200,
        data: { coreCreateRoutingOperation: { id: input.id, version: 1 } },
      });
    }
    const { articleId, ...operation } = input;
    expect(await readerA.send(read, { articleId })).toEqual({
      status: 200,
      data: {
        coreRoutingOperations: {
          edges: [
            {
              node: {
                ...operation,
                version: 1,
                cycleTimeS: 3600 / 420,
                retoolTimeS: 0,
                fixedTimeS: 0,
                leadTimeS: 0,
                oeeTargetRatio: null,
                piecesPerCycle: '1.000000',
                cyclesPerPiece: '1.000000',
                sendAheadQuantity: '0.000000',
              },
            },
          ],
        },
      },
    });
    expect(await plantAdminB.send(read, variables)).toEqual(empty);
    const assign = `mutation ($input: CoreSetArticlePlantsInput!) {
      coreSetArticlePlants(input: $input) { allPlants }
    }`;
    expect(
      await companyAdmin.send(assign, {
        input: { id: articleId, expectedVersion: 1, allPlants: true, plants: [] },
      }),
    ).toMatchObject({ data: { coreSetArticlePlants: { allPlants: true } } });
    expect(await plantAdminB.send(read, variables)).toMatchObject({
      data: {
        coreRoutingOperations: {
          edges: [{ node: { id: input.id, version: 1, cycleTimeS: 3600 / 420 } }],
        },
      },
    });
  });

  it('refuses invalid rates and duplicate operation numbers without replacing a step', async () => {
    const { companyAdmin, input } = await setup();
    for (const invalid of [
      { cycleTime: { value: 0, unit: 'PIECES_PER_HOUR' } },
      { piecesPerCycle: '0.0000001' },
      { oeeTargetRatio: '1.2' },
    ]) {
      expect(await companyAdmin.send(create, { input: { ...input, ...invalid } })).toMatchObject({
        errors: [{ extensions: { code: 'BAD_USER_INPUT' } }],
      });
    }
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { version: 1 } },
    });
    expect(
      await companyAdmin.send(create, { input: { ...input, id: randomUUID() } }),
    ).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT' } }],
    });
    expect(await companyAdmin.send(read, { articleId: input.articleId })).toMatchObject({
      data: { coreRoutingOperations: { edges: [{ node: { id: input.id, version: 1 } }] } },
    });
  });

  it('changes rates without losing precision or accepting a stale edit', async () => {
    const { companyAdmin, input } = await setup();
    expect(await companyAdmin.send(create, { input })).toMatchObject({
      data: { coreCreateRoutingOperation: { version: 1 } },
    });
    const edit = {
      id: input.id,
      expectedVersion: 1,
      cycleTime: { unit: 'MINUTE', value: 0.25 },
      piecesPerCycle: '123456789012.123456',
      leadTime: { value: 4.5, unit: 'SECOND' },
      oeeTargetRatio: '0.85',
    };
    expect(await companyAdmin.send(update, { input: edit })).toEqual({
      status: 200,
      data: {
        coreUpdateRoutingOperation: {
          id: input.id,
          version: 2,
          cycleTimeS: 15,
          piecesPerCycle: edit.piecesPerCycle,
          leadTimeS: 4.5,
          oeeTargetRatio: 0.85,
        },
      },
    });
    expect(
      await companyAdmin.send(update, {
        input: { ...edit, leadTime: { value: 99, unit: 'SECOND' } },
      }),
    ).toMatchObject({
      errors: [{ extensions: { code: 'CONFLICT' } }],
    });
    expect(await companyAdmin.send(read, { articleId: input.articleId })).toMatchObject({
      data: {
        coreRoutingOperations: {
          edges: [{ node: { version: 2, name: input.name, leadTimeS: 4.5 } }],
        },
      },
    });
  });
});
