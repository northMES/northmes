// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { saveDataLanguage } from '@northmes/core-contracts';
import type { Transaction } from 'kysely';
import type { z } from 'zod';
import { dataLanguageKey, dataLanguageScope, loadDataLanguage } from '../data-language.service.ts';
import { appendSettings, type SettingsDatabase, staleSettings } from '../settings.ts';

type Input = z.output<typeof saveDataLanguage.input>;

export const saveDataLanguageHandler = {
  async scope(input: Input) {
    return dataLanguageScope(input.companyId).companyId;
  },
  async handle(input: Input, { tx }: { tx: Transaction<SettingsDatabase> }) {
    const { companyId, version, reason } = input;
    const { principal } = dataLanguageScope(companyId);
    const current = await loadDataLanguage(tx, companyId);
    if (current.version !== version) throw staleSettings();
    const dataLanguage = input.dataLanguage ?? null;
    if (dataLanguage === current.dataLanguage) return current;
    await appendSettings(tx, {
      module_id: dataLanguageKey,
      scope_id: companyId,
      overrides: dataLanguage === null ? {} : { dataLanguage },
      version: version + 1,
      requires_company_keys: [],
      actor_id: principal.userId,
      reason,
    });
    return { dataLanguage, version: version + 1 };
  },
};
