// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { presentationSettings, type savePresentationSettings } from '@northmes/core-contracts';
import type { Transaction } from 'kysely';
import { z } from 'zod';
import { forbidden } from '../access/request-scope.ts';
import { invalidInput } from '../invalid-input.ts';
import {
  loadPresentation,
  presentationKey,
  presentationRecord,
  presentationScope,
  storedPresentation,
} from '../presentation.service.ts';
import { appendSettings, type SettingsDatabase, staleSettings } from '../settings.ts';

type Input = z.output<typeof savePresentationSettings.input>;
const patch = z.partialRecord(presentationSettings.keyof(), z.string().nullable());

function applyChanges(current: z.output<typeof presentationSettings>, changes: string) {
  let decoded: unknown;
  try {
    decoded = JSON.parse(changes);
  } catch {
    throw invalidInput(
      'core.invalid_presentation_json',
      'Expected a JSON object of presentation settings.',
      'changes',
    );
  }
  const parsed = patch.safeParse(decoded);
  if (!parsed.success || Object.keys(parsed.data).length === 0)
    throw invalidInput(
      'core.invalid_presentation_changes',
      'Only dateFormat, hourCycle and numberFormat can change.',
      'changes',
    );
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(parsed.data)) {
    if (value === null) delete merged[key];
    else merged[key] = value;
  }
  const result = storedPresentation.safeParse(merged);
  if (!result.success)
    throw invalidInput(
      'core.invalid_presentation_format',
      'Invalid presentation format.',
      'changes',
    );
  return result.data;
}

function writeScope(input: Input) {
  const scope = presentationScope(input.companyId);
  const scopeId = input.company ? scope.companyId : scope.plantId;
  if (!scopeId) throw forbidden('Choose a plant to change plant formats.');
  return { scope, scopeId };
}

export const savePresentationSettingsHandler = {
  async scope(input: Input) {
    return writeScope(input).scopeId;
  },
  async handle(input: Input, { tx }: { tx: Transaction<SettingsDatabase> }) {
    const { scope, scopeId } = writeScope(input);
    const current = await loadPresentation(tx, scope);
    const target = input.company ? current.company : current.plant;
    if (target.version !== input.version) throw staleSettings();
    const overrides = applyChanges(target.overrides, input.changes);
    if (
      presentationSettings.keyof().options.every((key) => overrides[key] === target.overrides[key])
    )
      return presentationRecord(current);
    await appendSettings(tx, {
      module_id: presentationKey,
      scope_id: scopeId,
      version: target.version + 1,
      overrides,
      requires_company_keys: target.requires,
      actor_id: scope.principal.userId,
      reason: input.reason,
    });
    return presentationRecord(await loadPresentation(tx, scope));
  },
};
