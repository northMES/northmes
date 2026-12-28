// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { replaceDraft } from '@northmes/planning-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { replaceDraftHandler } from '../../../core/commands/replace-draft.handler.ts';
import { ScheduleDraft } from '../types/schedule-draft.type.ts';
export const ReplaceDraft = defineCommand(replaceDraft, {
  returns: () => ScheduleDraft,
  ...replaceDraftHandler,
});
