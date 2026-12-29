// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { commitScheduleChanges } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { commitScheduleChangesHandler } from '../../../core/commands/commit-schedule-changes.handler.ts';
import { ScheduleSaveResult } from '../types/schedule-save-result.type.ts';
export const CommitScheduleChanges = defineCommand(commitScheduleChanges, {
  returns: () => ScheduleSaveResult,
  ...commitScheduleChangesHandler,
});
