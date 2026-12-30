// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUIDv7 } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { GqlAnswer, GqlClient } from './gql-client.ts';

/** What the suite reads of a register's definition from defineMasterData. */
export interface MasterDataRegister {
  /** The module's GraphQL name, such as core. */
  readonly module: string;
  /** The entity in PascalCase, such as EquipmentGroup. */
  readonly entity: string;
  /** The entity's plural in PascalCase, such as EquipmentGroups: the list field's name. */
  readonly plural: string;
  readonly scopes: readonly string[];
}

/**
 * One company with two plants, A and B, and clients: each holds the role its name says where its
 * name says, and sends its requests at the plant it names, or in company settings without one.
 */
export interface MasterDataPlace {
  readonly company: string;
  /** Another company, whose id a request of this company may not name. */
  readonly otherCompany: string;
  readonly plantA: string;
  readonly plantB: string;
  /** Company admin, at plant A. */
  readonly companyAdmin: GqlClient;
  /** Plant admin of plant A, at plant A. */
  readonly plantAdminA: GqlClient;
  /** Plant admin of plant B, at plant B. */
  readonly plantAdminB: GqlClient;
  /** A user who holds only the register's read permission at plant A, at plant A. */
  readonly readerA: GqlClient;
  /** Company admin in company settings: without x-northmes-plant. */
  readonly companySettings: GqlClient;
}

export interface MasterDataContractOptions {
  /** The story id that starts each test name, such as E06-S04. */
  readonly story: string;
  /** Company-only rows are visible at both plants unless ownFields maps them to A only. */
  readonly mappedToPlantA?: boolean;
  /** A fresh place for one test. */
  given(): Promise<MasterDataPlace>;
  /**
   * The register's own fields that a create and an update send next to the kit's, or a function
   * that gives them for a place, such as a reference to a row the place holds. None by default.
   */
  readonly ownFields?:
    | Readonly<Record<string, unknown>>
    | ((place: MasterDataPlace) => Promise<Readonly<Record<string, unknown>>>);
}

/** A row as the suite selects it. */
interface Row {
  readonly id: string;
  readonly code: string;
  readonly version: number;
  readonly archivedAt: string | null;
}

/** The GraphQL code and errorCode of an answer's first error, or undefined for none. */
function refusal(answer: GqlAnswer) {
  const extensions = answer.errors?.[0]?.extensions;
  return extensions && { code: extensions.code, errorCode: extensions.errorCode };
}

const codeTaken = { code: 'CONFLICT', errorCode: 'core.code_taken' };
const forbidden = { code: 'FORBIDDEN', errorCode: 'core.forbidden' };

/**
 * The master-data kit's contract suite (ADR 0022), which every register runs once: create, the
 * code rule of ADR 0009 with its case and its scopes, archive, restore, the version check, the
 * permission check, and what each plant reads. A register at plant scope only skips the company
 * cases, and checks that company settings cannot create a row. Call it in the body of a describe
 * of the register's tests, with an app that serves the register's GraphQL fields.
 */
export function masterDataContract(
  register: MasterDataRegister,
  options: MasterDataContractOptions,
): void {
  const { module, entity, plural, scopes } = register;
  const atCompany = scopes.includes('company');
  const companyOnly = atCompany && !scopes.includes('plant');
  const mixed = atCompany && !companyOnly;
  if (options.mappedToPlantA && !companyOnly) {
    throw new Error('mappedToPlantA requires a company-only register');
  }
  const field = `${module}${entity}`;
  const type = `${module[0]?.toUpperCase()}${module.slice(1)}`;
  const fields = `id code version archivedAt${mixed ? ' scope' : ''}`;
  const mutation = (action: string) => `mutation ($input: ${type}${action}${entity}Input!) {
    ${module}${action}${entity}(input: $input) { ${fields} }
  }`;
  const listField = `${module}${plural}`;
  const list = `query ($includeArchived: Boolean, $companyId: ID) {
    ${listField}(includeArchived: $includeArchived, companyId: $companyId) {
      totalCount edges { node { code } }
    }
  }`;
  const { story, ownFields } = options;
  // The own fields of the test that runs, set when it takes its place.
  let own: Readonly<Record<string, unknown>> = {};

  /** A fresh place for one test, with the own fields its writes send. */
  async function given(): Promise<MasterDataPlace> {
    const place = await options.given();
    own = typeof ownFields === 'function' ? await ownFields(place) : (ownFields ?? {});
    return place;
  }

  /** Sends a create of `code` at `scope`, as `client`, in company settings with `companyId`. */
  async function create(
    client: GqlClient,
    code: string,
    scope: 'company' | 'plant' = 'plant',
    companyId?: string,
  ) {
    const answer = await client.send(mutation('Create'), {
      input: {
        id: randomUUIDv7(),
        code,
        name: `${entity} ${code}`,
        ...own,
        ...(mixed ? { scope } : {}),
        ...(companyId === undefined ? {} : { companyId }),
      },
    });
    return { answer, row: answer.data?.[`${module}Create${entity}`] as Row | undefined };
  }

  /** The codes that `client` lists, by code, in company settings those of company `companyId`. */
  async function codes(client: GqlClient, includeArchived = false, companyId?: string) {
    const answer = await client.send<Record<string, { edges: { node: { code: string } }[] }>>(
      list,
      { includeArchived, companyId },
    );
    expect(answer.errors).toBeUndefined();
    return (answer.data?.[listField]?.edges ?? []).map(({ node }) => node.code);
  }

  /** Sends an update of row `id` on version 1 that keeps its code, as `client`. */
  function rename(client: GqlClient, id: string | undefined, code: string) {
    return client.send(mutation('Update'), {
      input: { id, expectedVersion: 1, code, name: 'Renamed', ...own },
    });
  }

  describe(`the master-data contract of ${module}.${entity}`, () => {
    it(`${story} a single row query reports BAD_USER_INPUT on each malformed id`, async () => {
      const place = await given();
      const query = `query ($id: ID!, $companyId: ID) {
        ${field}(id: $id, companyId: $companyId) { id }
      }`;

      for (const argument of ['id', 'companyId']) {
        const answer = await place.readerA.send(query, {
          id: randomUUIDv7(),
          companyId: place.company,
          [argument]: 'invalid',
        });

        expect(answer.errors?.[0]?.extensions).toMatchObject({
          code: 'BAD_USER_INPUT',
          fieldErrors: [{ path: [argument] }],
        });
      }
    });

    if (companyOnly) {
      it(`${story} company settings create a company row and refuse another company`, async () => {
        const place = await given();
        const { answer, row } = await create(
          place.companySettings,
          ' C-1 ',
          'company',
          place.company,
        );
        expect(answer.errors).toBeUndefined();
        expect(row).toMatchObject({ code: 'C-1', version: 1, archivedAt: null });
        const plant = await place.companyAdmin.send(mutation('Create'), {
          input: { ...own, id: randomUUIDv7(), code: 'P-1', name: 'Plant row', scope: 'plant' },
        });
        expect(plant.errors?.length).toBeGreaterThan(0);
        expect(plant.data ?? null).toBeNull();
        const other = await create(place.companySettings, 'C-2', 'company', place.otherCompany);
        expect(refusal(other.answer)).toEqual(forbidden);
        expect(
          refusal(await place.companySettings.send(list, { companyId: place.otherCompany })),
        ).toEqual(forbidden);
        expect(await codes(place.companySettings, false, place.company)).toEqual(['C-1']);
      });

      it(`${story} plant reads respect the company row's plant visibility by id and in the list`, async () => {
        const place = await given();
        const { row } = await create(place.companyAdmin, 'C-1');
        expect(row?.code).toBe('C-1');
        for (const [client, visible] of [
          [place.readerA, true],
          [place.plantAdminB, !options.mappedToPlantA],
        ] as const) {
          expect(await codes(client)).toEqual(visible ? ['C-1'] : []);
          const read = await client.send(`query ($id: ID!) { ${field}(id: $id) { code } }`, {
            id: row?.id,
          });
          expect(read.errors).toBeUndefined();
          expect(read.data?.[field]).toEqual(visible ? { code: 'C-1' } : null);
        }
      });

      it(`${story} a Plant admin and a reader cannot write a company row`, async () => {
        const place = await given();
        const { row } = await create(place.companyAdmin, 'C-1');
        expect(row?.version).toBe(1);
        for (const client of [place.plantAdminA, place.readerA]) {
          expect(refusal((await create(client, 'C-2')).answer)).toEqual(forbidden);
          expect(refusal(await rename(client, row?.id, 'C-1'))).toEqual(forbidden);
          expect(
            refusal(
              await client.send(mutation('Archive'), {
                input: { id: row?.id, expectedVersion: 1 },
              }),
            ),
          ).toEqual(forbidden);
        }
      });

      it(`${story} company settings enforce versions and keep an archived code reserved across case`, async () => {
        const place = await given();
        const client = place.companySettings;
        const { row } = await create(client, 'C-1', 'company', place.company);
        expect(row?.version).toBe(1);
        const changed = await rename(client, row?.id, 'C-1');
        expect(changed.data?.[`${module}Update${entity}`]).toMatchObject({ version: 2 });
        expect(refusal(await rename(client, row?.id, 'C-1'))?.errorCode).toBe(
          'core.version_conflict',
        );
        const archive = await client.send(mutation('Archive'), {
          input: { id: row?.id, expectedVersion: 2 },
        });
        expect(archive.errors).toBeUndefined();
        const archived = { id: row?.id, expectedVersion: 3 };
        const edit = await client.send(mutation('Update'), {
          input: { ...own, ...archived, code: 'C-1', name: 'Archived' },
        });
        expect(refusal(edit)?.errorCode).toBe('core.archived');
        expect(
          refusal(await place.plantAdminA.send(mutation('Restore'), { input: archived })),
        ).toEqual(forbidden);
        expect(await codes(client, false, place.company)).toEqual([]);
        expect(await codes(client, true, place.company)).toEqual(['C-1']);
        expect(refusal((await create(place.companyAdmin, 'c-1')).answer)).toEqual(codeTaken);
        const restore = await client.send(mutation('Restore'), {
          input: { id: row?.id, expectedVersion: 3 },
        });
        expect(restore.data?.[`${module}Restore${entity}`]).toMatchObject({
          version: 4,
          archivedAt: null,
        });
        expect(await codes(client, false, place.company)).toEqual(['C-1']);
      });
      return;
    }

    it(`${story} a Plant admin creates a row at the plant with version 1, which the plant lists by code`, async () => {
      const place = await given();

      const { answer, row } = await create(place.plantAdminA, ' M-2 ');
      await create(place.plantAdminA, 'M-1');

      expect(answer.errors).toBeUndefined();
      expect(row).toMatchObject({ code: 'M-2', version: 1, archivedAt: null });
      expect(await codes(place.plantAdminA)).toEqual(['M-1', 'M-2']);
    });

    it(`${story} a code that a row of the plant uses, in any case, is core.code_taken`, async () => {
      const place = await given();
      await create(place.plantAdminA, 'M-1');

      const { answer } = await create(place.plantAdminA, 'm-1');

      expect(refusal(answer)).toEqual(codeTaken);
    });

    it(`${story} plant B may use a code that plant A uses, and neither plant lists the other's row`, async () => {
      const place = await given();
      await create(place.plantAdminA, 'M-1');

      const { answer } = await create(place.plantAdminB, 'M-1');
      await create(place.plantAdminB, 'M-2');

      expect(answer.errors).toBeUndefined();
      expect(await codes(place.plantAdminA)).toEqual(['M-1']);
      expect(await codes(place.plantAdminB)).toEqual(['M-1', 'M-2']);
    });

    it(`${story} an archived row leaves the list unless includeArchived asks for it, keeps its code, and is restored`, async () => {
      const place = await given();
      const { row } = await create(place.plantAdminA, 'M-1');
      const archive = await place.plantAdminA.send(mutation('Archive'), {
        input: { id: row?.id, expectedVersion: 1 },
      });

      const hidden = await codes(place.plantAdminA);
      const shown = await codes(place.plantAdminA, true);
      const { answer: reused } = await create(place.plantAdminA, 'M-1');
      const restore = await place.plantAdminA.send(mutation('Restore'), {
        input: { id: row?.id, expectedVersion: 2 },
      });

      expect(archive.errors).toBeUndefined();
      expect(hidden).toEqual([]);
      expect(shown).toEqual(['M-1']);
      expect(refusal(reused)).toEqual(codeTaken);
      expect(restore.data?.[`${module}Restore${entity}`]).toMatchObject({
        version: 3,
        archivedAt: null,
      });
    });

    it(`${story} an update on a version the row has moved past is core.version_conflict, and an archived row is core.archived`, async () => {
      const place = await given();
      const { row } = await create(place.plantAdminA, 'M-1');
      const input = { id: row?.id, code: 'M-1', name: 'Renamed', ...own };
      const renamed = await place.plantAdminA.send(mutation('Update'), {
        input: { ...input, expectedVersion: 1 },
      });

      const stale = await place.plantAdminA.send(mutation('Update'), {
        input: { ...input, expectedVersion: 1 },
      });
      await place.plantAdminA.send(mutation('Archive'), {
        input: { id: row?.id, expectedVersion: 2 },
      });
      const archived = await place.plantAdminA.send(mutation('Update'), {
        input: { ...input, expectedVersion: 3 },
      });

      expect(renamed.data?.[`${module}Update${entity}`]).toMatchObject({ version: 2 });
      expect(refusal(stale)).toEqual({ code: 'CONFLICT', errorCode: 'core.version_conflict' });
      expect(refusal(archived)?.errorCode).toBe('core.archived');
    });

    it(`${story} a user with the read permission only may list, but not create, change or archive`, async () => {
      const place = await given();
      const { row } = await create(place.plantAdminA, 'M-1');

      const { answer: created } = await create(place.readerA, 'M-2');
      const renamed = await rename(place.readerA, row?.id, 'M-1');
      const archived = await place.readerA.send(mutation('Archive'), {
        input: { id: row?.id, expectedVersion: 1 },
      });

      expect(await codes(place.readerA)).toEqual(['M-1']);
      expect([created, renamed, archived].map(refusal)).toEqual([forbidden, forbidden, forbidden]);
    });

    it(`${story} plant B cannot read, change or archive a row of plant A, which it finds as not there`, async () => {
      const place = await given();
      const { row } = await create(place.plantAdminA, 'M-1');

      const read = await place.plantAdminB.send(`query ($id: ID!) { ${field}(id: $id) { id } }`, {
        id: row?.id,
      });
      const renamed = await rename(place.plantAdminB, row?.id, 'M-1');
      const archived = await place.plantAdminB.send(mutation('Archive'), {
        input: { id: row?.id, expectedVersion: 1 },
      });

      expect(read.data?.[field]).toBeNull();
      expect([renamed, archived].map((answer) => answer.data ?? null)).toEqual([null, null]);
      expect([renamed, archived].map((answer) => refusal(answer)?.code)).toEqual([
        'NOT_FOUND',
        'NOT_FOUND',
      ]);
    });

    it(`${story} in company settings a Company admin lists every row of the company with companyId, and another company's id is core.forbidden`, async () => {
      const place = await given();
      await create(place.plantAdminA, 'A-1');
      await create(place.plantAdminB, 'B-1');

      const listed = await codes(place.companySettings, false, place.company);
      const other = await place.companySettings.send(list, { companyId: place.otherCompany });

      expect(listed).toEqual(['A-1', 'B-1']);
      expect(other.data ?? null).toBeNull();
      expect(refusal(other)).toEqual(forbidden);
    });

    if (!atCompany) {
      it(`${story} in company settings a create is core.plant_forbidden, because a row sits at a plant`, async () => {
        const place = await given();

        const { answer } = await create(place.companySettings, 'M-1');

        expect(answer.data ?? null).toBeNull();
        expect(refusal(answer)).toEqual({ code: 'FORBIDDEN', errorCode: 'core.plant_forbidden' });
      });
      return;
    }

    it(`${story} a Company admin creates a row at the company, which every plant lists next to its own`, async () => {
      const place = await given();

      const { answer, row } = await create(place.companyAdmin, 'C-1', 'company');
      await create(place.plantAdminA, 'A-1');
      await create(place.plantAdminB, 'B-1');

      expect(answer.errors).toBeUndefined();
      expect(row).toMatchObject({ code: 'C-1', scope: 'company' });
      expect(await codes(place.plantAdminA)).toEqual(['A-1', 'C-1']);
      expect(await codes(place.plantAdminB)).toEqual(['B-1', 'C-1']);
    });

    it(`${story} a Plant admin may not create, change or archive a row of the company`, async () => {
      const place = await given();
      const { row } = await create(place.companyAdmin, 'C-1', 'company');

      const { answer: created } = await create(place.plantAdminA, 'C-2', 'company');
      const renamed = await rename(place.plantAdminA, row?.id, 'C-1');
      const archived = await place.plantAdminA.send(mutation('Archive'), {
        input: { id: row?.id, expectedVersion: 1 },
      });

      expect([created, renamed, archived].map(refusal)).toEqual([forbidden, forbidden, forbidden]);
    });

    it(`${story} in company settings a Company admin creates a row at the company with companyId; a plant row there is refused on scope, and another company's id is core.forbidden`, async () => {
      const place = await given();

      const { answer, row } = await create(place.companySettings, 'C-1', 'company', place.company);
      const { answer: atPlant } = await create(
        place.companySettings,
        'C-2',
        'plant',
        place.company,
      );
      const { answer: other } = await create(
        place.companySettings,
        'C-3',
        'company',
        place.otherCompany,
      );

      expect(answer.errors).toBeUndefined();
      expect(row).toMatchObject({ code: 'C-1', scope: 'company' });
      expect(atPlant.errors?.[0]?.extensions).toMatchObject({
        code: 'BAD_USER_INPUT',
        fieldErrors: [{ path: ['scope'] }],
      });
      expect(refusal(other)).toEqual(forbidden);
      expect(await codes(place.plantAdminB)).toEqual(['C-1']);
    });

    it(`${story} a plant code that the company uses is core.code_taken, and so is a company code that a plant uses`, async () => {
      const place = await given();
      await create(place.companyAdmin, 'C-1', 'company');
      await create(place.plantAdminB, 'B-1');

      const { answer: atPlant } = await create(place.plantAdminA, 'c-1');
      const { answer: atCompanyOfB } = await create(place.companyAdmin, 'b-1', 'company');

      expect(refusal(atPlant)).toEqual(codeTaken);
      expect(refusal(atCompanyOfB)).toEqual(codeTaken);
    });

    it(`${story} the refusal of a company code that another plant uses names neither that plant nor its row`, async () => {
      const place = await given();
      const { row } = await create(place.plantAdminB, 'B-1');

      const { answer } = await create(place.companyAdmin, 'B-1', 'company');
      const text = JSON.stringify(answer.errors);

      expect(refusal(answer)).toEqual(codeTaken);
      expect(text).not.toContain(place.plantB);
      expect(text).not.toContain(row?.id ?? 'no row');
    });
  });
}
