// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_PRESENTATION } from '@northmes/contracts/format';
import {
  presentationSettings,
  resolvePresentationSettings,
  savePresentationSettings,
} from '@northmes/core-contracts';
import type { ServerEnv } from '@northmes/sdk/config';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { readSettings as effectiveSettings } from '@northmes/sdk/settings';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { isExamplePlant } from '../../../example-plants.ts';
import { type Principal, runAs } from '../../../principal.ts';
import type { CoreDatabase } from '../infrastructure/database.ts';
import { accessOf, atPlant, canOpen } from './access/access.ts';
import { plantForbidden } from './access/principal.service.ts';
import { forbidden, type RequestScope, readIn, requestScope } from './access/request-scope.ts';
import { readSettings, type SettingsDatabase } from './settings.ts';

export const presentationKey = 'core.presentation';
export const storedPresentation = z.looseObject(presentationSettings.shape);

export function presentationScope(companyId?: string) {
  const scope = requestScope(savePresentationSettings.permission, companyId);
  if (scope.principal.scopes.get(scope.companyId)?.parentId !== null)
    throw forbidden('Choose a company for presentation settings.');
  return scope;
}

export async function loadPresentation(
  tx: Transaction<SettingsDatabase>,
  { companyId, plantId }: Pick<RequestScope, 'companyId' | 'plantId'>,
) {
  const rows = await readSettings(
    tx,
    presentationKey,
    plantId ? [companyId, plantId] : [companyId],
  );
  function at(id?: string) {
    const row = rows.find((r) => r.scope_id === id);
    return {
      version: row?.version ?? 0,
      overrides: storedPresentation.parse(row?.overrides ?? {}),
      requires: row?.requires_company_keys ?? [],
    };
  }
  const company = at(companyId);
  const plant = at(plantId);
  return { company, plant, ...resolvePresentationSettings(company.overrides, plant.overrides) };
}

export function presentationRecord({
  company,
  plant,
  values,
  sources,
}: Awaited<ReturnType<typeof loadPresentation>>) {
  return {
    companyVersion: company.version,
    plantVersion: plant.version,
    rules: presentationSettings.keyof().options.map((key) => ({
      key,
      value: values[key],
      source: sources[key],
      companyValue: company.overrides[key] ?? null,
    })),
  };
}

@Injectable()
export class PresentationService {
  constructor(
    @Inject(DATABASE) private readonly db: ScopedDatabase<SettingsDatabase & CoreDatabase>,
    @Inject(ConfigService) private readonly config: ConfigService<ServerEnv, true>,
  ) {}

  async boot(principal: Principal, address: string) {
    // The plant directory is readable before scope resolution. Only open a
    // settings transaction after checking the session and any plant header.
    const [company, local] = address.split('/');
    const candidates = await this.db.transaction((tx) => {
      const query = tx
        .selectFrom('core.plant as p')
        .innerJoin('core.company as c', 'c.id', 'p.company_id')
        .select(['p.id', 'p.slug', 'p.name', 'p.company_id', 'p.time_zone'])
        .where('p.slug', '=', local ?? address);
      return (local === undefined ? query : query.where('c.slug', '=', company ?? '')).execute();
    });
    const matches = candidates.filter(({ id }) => canOpen(principal, id));
    const [plant] = matches;
    if (!plant || matches.length !== 1 || (principal.plantId && principal.plantId !== plant.id))
      throw plantForbidden(address);
    const { id, slug, name, company_id: companyId, time_zone: timeZone } = plant;
    const { readScopes } = atPlant(accessOf([...principal.scopes.values()]), id);
    const { values } = await runAs({ ...principal, plantId: id, readScopes, writeScopes: [] }, () =>
      this.db.transaction((tx) =>
        effectiveSettings(
          presentationSettings,
          DEFAULT_PRESENTATION,
          { companyId, plantId: id },
          (ids) => readSettings(tx, presentationKey, ids),
        ),
      ),
    );
    const examples = isExamplePlant(this.config.get('NODE_ENV', { infer: true }), companyId, id);
    return {
      plant: {
        id,
        slug,
        name,
        timeZone,
        presentation: values,
        ...(examples && { examples: true }),
      },
    };
  }

  read(companyId?: string) {
    const scope = presentationScope(companyId);
    return readIn(scope, () =>
      this.db.transaction(async (tx) => presentationRecord(await loadPresentation(tx, scope))),
    );
  }
}
