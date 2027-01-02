// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { ManualStockItem } from '../types/manual-stock-item.type.ts';
import { StockCount } from '../types/stock-count.type.ts';
import { StockRequirement } from '../types/stock-requirement.type.ts';

export const stockList = defineList({
  name: 'ManualStockItem',
  node: () => ManualStockItem,
  sortFields: { CODE: { column: 'code', type: 'text' }, NAME: { column: 'name', type: 'text' } },
  defaultOrderBy: [{ field: 'CODE' }],
  search: ['code', 'name'],
});
export type StockArgs = Parameters<typeof stockList.page>[2];

export const countList = defineList({
  name: 'StockCount',
  node: () => StockCount,
  sortFields: { VERSION: { column: 'version', type: 'integer' } },
  defaultOrderBy: [{ field: 'VERSION', direction: 'DESC' }],
  search: ['reason'],
});
export type CountArgs = Parameters<typeof countList.page>[2];

export const requirementList = defineList({
  name: 'StockRequirement',
  node: () => StockRequirement,
  sortFields: {
    ORDER: { column: 'order_number', type: 'text' },
    SEQUENCE: { column: 'sequence', type: 'integer' },
  },
  defaultOrderBy: [{ field: 'ORDER' }, { field: 'SEQUENCE' }],
  search: ['order_number', 'operation_number'],
});
export type RequirementArgs = Parameters<typeof requirementList.page>[2];
