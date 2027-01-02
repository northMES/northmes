// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable } from '@nestjs/common';
import { dataLanguageSettings, saveDataLanguage } from '@northmes/core-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { currentPrincipal, runAs } from '../../../principal.ts';
import { can, inCompanies } from './access/access.ts';
import { forbidden, readIn, requestScope } from './access/request-scope.ts';
import { invalidInput } from './invalid-input.ts';
import { readSettings, type SettingsDatabase } from './settings.ts';

export const dataLanguageKey = 'core.dataLanguage';

export function dataLanguageScope(companyId: string) {
  const permission = saveDataLanguage.permission;
  const scope = requestScope(permission, companyId);
  const { principal } = scope;
  if (principal.scopes.get(companyId)?.parentId !== null || !can(principal, permission, companyId))
    throw forbidden('Managing the data language requires permission at the company.');
  return scope;
}

export async function loadDataLanguage(tx: Transaction<SettingsDatabase>, companyId: string) {
  const [row] = await readSettings(tx, dataLanguageKey, [companyId]);
  return {
    dataLanguage: dataLanguageSettings.parse(row?.overrides ?? {}).dataLanguage ?? null,
    version: row?.version ?? 0,
  };
}

@Injectable()
export class DataLanguageService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<SettingsDatabase>) {}

  // coreCompanies spans the user's companies even when a plant is open. Read only their roots.
  async forCompanies(ids: readonly string[]) {
    const principal = currentPrincipal();
    if (!principal) throw forbidden('Sign in to read the company data language.');
    const requested = new Set(ids);
    const access = inCompanies(principal, (id) => requested.has(id));
    const readScopes = access.readScopes.filter(
      (id) => principal.scopes.get(id)?.parentId === null,
    );
    const rows = await runAs({ ...principal, readScopes, writeScopes: [] }, () =>
      this.db.transaction((tx) => readSettings(tx, dataLanguageKey, [...ids])),
    );
    const languages = new Map(
      rows.map((row) => [row.scope_id, dataLanguageSettings.parse(row.overrides).dataLanguage]),
    );
    return ids.map((id) => languages.get(id) ?? null);
  }

  read(companyId: string) {
    if (!z.uuid().safeParse(companyId).success)
      throw invalidInput('core.invalid_company_id', 'Choose a company.', 'companyId');
    return readIn(dataLanguageScope(companyId), () =>
      this.db.transaction((tx) => loadDataLanguage(tx, companyId)),
    );
  }
}
