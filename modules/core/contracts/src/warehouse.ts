// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineMasterData } from '@northmes/contracts';
import { z } from 'zod';

const plantId = z
  .uuid()
  .describe(
    'The plant this warehouse serves. A plant request sees only warehouses mapped to that plant.',
  );

/** Warehouse codes belong to the company. Each warehouse serves exactly one plant. */
export const warehouses = defineMasterData({
  module: 'core',
  entity: 'Warehouse',
  resource: 'warehouses',
  label: 'warehouse',
  permission: 'core.warehouse',
  scopes: ['company'],
  fields: z.object({
    plantId: plantId.describe(
      'A plant of the same company. A plant request can name only its own plant.',
    ),
  }),
  output: { plantId },
  filters: { plantId: plantId.describe('Limit visible warehouses to those mapped to this plant.') },
});
