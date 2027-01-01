// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { CustomerOrder } from '../types/customer-order.type.ts';
import { CustomerOrderLine } from '../types/customer-order-line.type.ts';
import { ProductionOrderDemand } from '../types/production-order-demand.type.ts';
export const lineList = defineList({
  name: 'CustomerOrderLine',
  node: () => CustomerOrderLine,
  sortFields: {
    ORDER_NUMBER: { column: 'order_number', type: 'text' },
    LINE_NUMBER: { column: 'line_number', type: 'integer' },
    QUANTITY: { column: 'quantity', type: 'numeric' },
  },
  defaultOrderBy: [{ field: 'ORDER_NUMBER' }, { field: 'LINE_NUMBER' }],
  search: ['order_number', 'customer_own_number'],
});
export type LineArgs = Parameters<typeof lineList.page>[2];
export const headerList = defineList({
  name: 'CustomerOrder',
  node: () => CustomerOrder,
  sortFields: { NUMBER: { column: 'number', type: 'text' } },
  defaultOrderBy: [{ field: 'NUMBER' }],
  search: ['number', 'customer_own_number'],
});
export type HeaderArgs = Parameters<typeof headerList.page>[2];

export const demandList = defineList({
  name: 'ProductionOrderDemand',
  node: () => ProductionOrderDemand,
  sortFields: {
    ORDER_NUMBER: { column: 'customer_order_number', type: 'text' },
    LINE_NUMBER: { column: 'line_number', type: 'integer' },
    QUANTITY: { column: 'quantity', type: 'numeric' },
  },
  defaultOrderBy: [{ field: 'ORDER_NUMBER' }, { field: 'LINE_NUMBER' }],
  search: ['production_order_number', 'customer_order_number'],
});
export type DemandArgs = Parameters<typeof demandList.page>[2];
