// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { planningSettings, type saveSettings } from '@northmes/planning-contracts';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { appendSettings, type SettingsDatabase, staleSettings } from '../../../core/public-api.ts';
import { invalidInput } from '../input-error.ts';
import {
  loadSettings,
  settingsRecord,
  settingsScope,
  storedSettings,
} from '../settings.service.ts';

type Input = z.output<typeof saveSettings.input>;
const patch = z.partialRecord(
  planningSettings.keyof(),
  z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]),
);

function applyChanges(current: z.output<typeof planningSettings>, changes: string) {
  let decoded: unknown;
  try {
    decoded = JSON.parse(changes);
  } catch {
    throw invalidInput(
      'planning.settings.invalid_json',
      'Expected a JSON object of planning rules.',
      'changes',
    );
  }
  const parsed = patch.safeParse(decoded);
  if (!parsed.success || Object.keys(parsed.data).length === 0)
    throw invalidInput(
      'planning.settings.invalid_changes',
      'Choose planning rules to change.',
      'changes',
    );
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  const result = storedSettings.safeParse(merged);
  if (!result.success)
    throw invalidInput(
      'planning.settings.invalid_value',
      'Invalid planning rule value.',
      'changes',
    );
  return result.data;
}

export const saveSettingsHandler = {
  async scope(input: Input) {
    const scope = settingsScope();
    return input.company ? scope.companyId : scope.plantId;
  },
  async handle(input: Input, { tx }: { tx: Transaction<SettingsDatabase> }) {
    const scope = settingsScope();
    const current = await loadSettings(tx, scope);
    const target = input.company ? current.company : current.plant;
    if (target.version !== input.version) throw staleSettings();
    const overrides = applyChanges(target.overrides, input.changes);
    const inheritsFactor =
      overrides.planningFactorSource === 'factor' && overrides.planningFactor === undefined;
    if (inheritsFactor && (input.company || current.company.overrides.planningFactor === undefined))
      throw invalidInput(
        'planning.settings.factor_required',
        'Set a planning factor at the plant or its company.',
        'changes',
      );
    if (JSON.stringify(overrides) === JSON.stringify(target.overrides))
      return settingsRecord(current);
    await appendSettings(tx, {
      module_id: 'planning',
      scope_id: input.company ? scope.companyId : scope.plantId,
      version: target.version + 1,
      overrides,
      requires_company_keys: [
        ...target.requires.filter((key) => key !== 'planningFactor'),
        ...(inheritsFactor ? ['planningFactor'] : []),
      ],
      actor_id: scope.actorId,
      reason: input.reason,
    });
    return settingsRecord(await loadSettings(tx, scope));
  },
};
