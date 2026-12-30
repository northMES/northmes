// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { ProductionOrder } from '../types/production-order.type.ts';

export const productionOrderList = defineList({
  name: 'ProductionOrder',
  node: () => ProductionOrder,
  sortFields: { NUMBER: { column: 'number', type: 'text' } },
  defaultOrderBy: [{ field: 'NUMBER' }],
  search: ['number'],
});
export type ProductionOrderArgs = Parameters<typeof productionOrderList.page>[2];
