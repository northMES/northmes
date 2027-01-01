// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2027 Krister Johansson trading as Flexmatic
import { renamePlant } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { renamePlantHandler } from '../../../core/commands/rename-plant.handler.ts';
import { Plant } from '../types/plant.type.ts';

export const RenamePlant = defineCommand(renamePlant, {
  returns: () => Plant,
  ...renamePlantHandler,
});
