// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable } from '@nestjs/common';
import {
  planningDefaults,
  planningSettings,
  resolvePlanningSettings,
} from '@northmes/planning-contracts';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { readSettings as effectiveSettings } from '@northmes/sdk/settings';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { readSettings, requestScope, type SettingsDatabase } from '../../core/public-api.ts';

function plantScope(permission: 'planning.settings:manage' | 'planning.productionOrder:read') {
  const { companyId, plantId, principal } = requestScope(permission);
  if (!plantId) throw new Error('Planning settings require a plant');
  return { companyId, plantId, actorId: principal.userId };
}

export function settingsScope() {
  return plantScope('planning.settings:manage');
}

// A rollback can encounter fields added by a newer release. Carry them through
// edits, but expose only fields in this version's definition.
export const storedSettings = z.looseObject(planningSettings.shape);

function effectiveRules(
  tx: Transaction<SettingsDatabase>,
  scope: ReturnType<typeof settingsScope>,
) {
  return effectiveSettings(planningSettings, planningDefaults, scope, (ids) =>
    readSettings(tx, 'planning', ids),
  );
}

export async function loadSettings(
  tx: Transaction<SettingsDatabase>,
  { companyId, plantId }: Pick<ReturnType<typeof settingsScope>, 'companyId' | 'plantId'>,
) {
  const rows = await readSettings(tx, 'planning', [companyId, plantId]);
  function at(id: string) {
    const row = rows.find((r) => r.scope_id === id);
    return {
      version: row?.version ?? 0,
      overrides: storedSettings.parse(row?.overrides ?? {}),
      requires: row?.requires_company_keys ?? [],
    };
  }
  return { company: at(companyId), plant: at(plantId) };
}

function ruleText(value: unknown) {
  if (value === undefined) return null;
  return Array.isArray(value) ? JSON.stringify(value) : String(value);
}

export function settingsRecord({ company, plant }: Awaited<ReturnType<typeof loadSettings>>) {
  const { values, sources } = resolvePlanningSettings(company.overrides, plant.overrides);
  return {
    companyVersion: company.version,
    plantVersion: plant.version,
    rules: planningSettings.keyof().options.map((key) => ({
      key,
      value: ruleText(values[key]),
      source: sources[key] ?? null,
      companyValue: ruleText(company.overrides[key]),
    })),
  };
}

@Injectable()
export class SettingsService {
  constructor(@Inject(DATABASE) private readonly db: ScopedDatabase<SettingsDatabase>) {}

  timeline() {
    const scope = plantScope('planning.productionOrder:read');
    return this.db.transaction(async (tx) => {
      const { values } = await effectiveRules(tx, scope);
      return {
        boardBlockFields: values.boardBlockFields,
        boardHoverFields: values.boardHoverFields,
        deadlineRule: values.deadlineRule,
        frozenHours: values.frozenHours ?? null,
        leadTimeBasis: values.leadTimeBasis,
        retoolOverlapsLeadTime: values.retoolOverlapsLeadTime,
        planningFactorSource: values.planningFactorSource,
        planningFactor:
          values.planningFactorSource === 'factor' ? (values.planningFactor ?? null) : null,
      };
    });
  }

  deadlineRule() {
    const scope = plantScope('planning.productionOrder:read');
    return this.db.transaction(async (tx) => {
      const { values, sources } = await effectiveRules(tx, scope);
      return { value: values.deadlineRule, source: sources.deadlineRule };
    });
  }

  read() {
    const scope = settingsScope();
    return this.db.transaction(async (tx) => settingsRecord(await loadSettings(tx, scope)));
  }
}
