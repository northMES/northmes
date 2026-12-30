// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable } from '@nestjs/common';
import {
  presentationSettings,
  resolvePresentationSettings,
  savePresentationSettings,
} from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import type { Transaction } from 'kysely';
import { forbidden, type RequestScope, readIn, requestScope } from './access/request-scope.ts';
import { readSettings, type SettingsDatabase } from './settings.ts';

export const presentationKey = 'core.presentation';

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
      overrides: presentationSettings.parse(row?.overrides ?? {}),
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
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<SettingsDatabase>) {}

  read(companyId?: string) {
    const scope = presentationScope(companyId);
    return readIn(scope, () =>
      this.db.transaction(async (tx) => presentationRecord(await loadPresentation(tx, scope))),
    );
  }
}
