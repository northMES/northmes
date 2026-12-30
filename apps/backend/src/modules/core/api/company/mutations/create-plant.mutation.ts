// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { createPlant } from '@northmes/core-contracts';
import { defineCommand } from '@northmes/sdk/commands';
import { createPlantHandler } from '../../../core/commands/create-plant.handler.ts';
import { Plant } from '../types/plant.type.ts';

export const CreatePlant = defineCommand(createPlant, {
  returns: () => Plant,
  plantFree: true,
  ...createPlantHandler,
});
