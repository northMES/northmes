// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { BadRequestException, HttpStatus } from '@nestjs/common';
import { DomainError } from '@northmes/sdk/errors';
import type { Transaction } from 'kysely';

interface Change {
  module_id: string;
  scope_id: string;
  overrides: object;
  requires_company_keys: string[];
  actor_id: string;
  reason: string;
  version: number;
}

export type SettingsDatabase = { 'core.settings_change': Change };

// The SDK resolves effective fields. Editors also need the version and original overrides.
export function readSettings(
  tx: Transaction<SettingsDatabase>,
  moduleId: string,
  scopeIds: string[],
) {
  return tx
    .selectFrom('core.settings_change')
    .distinctOn('scope_id')
    .select(['scope_id', 'version', 'overrides', 'requires_company_keys'])
    .where('module_id', '=', moduleId)
    .where('scope_id', 'in', scopeIds)
    .orderBy('scope_id')
    .orderBy('version', 'desc')
    .execute();
}

export function staleSettings() {
  return new DomainError({
    code: 'core.version_conflict',
    status: HttpStatus.CONFLICT,
    message: 'Settings changed. Reload them and try again.',
  });
}

export async function appendSettings(tx: Transaction<SettingsDatabase>, change: Change) {
  // Two first edits can race even when there is no version to lock.
  const saved = await tx
    // biome-ignore lint/plugin/no-writes-outside-commands: core and planning settings commands share this append in the handler transaction.
    .insertInto('core.settings_change')
    .values(change)
    .onConflict((c) => c.columns(['scope_id', 'module_id', 'version']).doNothing())
    .returning('version')
    .executeTakeFirst()
    .catch((error: unknown) => {
      if (
        error instanceof Error &&
        'constraint' in error &&
        error.constraint === 'settings_required_company_value'
      )
        throw new BadRequestException(
          'A plant needs a company value. Set it at the company or change the plant override first.',
        );
      throw error;
    });
  if (!saved) throw staleSettings();
}
