// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { breakSoftLock } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { breakSoftLockHandler } from '../../../core/commands/break-soft-lock.handler.ts';
import { ScheduleDraft } from '../types/schedule-draft.type.ts';
export const BreakSoftLock = defineCommand(breakSoftLock, {
  returns: () => ScheduleDraft,
  ...breakSoftLockHandler,
});
