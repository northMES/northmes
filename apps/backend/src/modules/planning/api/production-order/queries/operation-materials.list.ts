// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { OperationMaterials } from '../types/operation-materials.type.ts';
import { OrderMaterial } from '../types/order-material.type.ts';

export const operationMaterialsList = defineList({
  name: 'OperationMaterials',
  node: () => OperationMaterials,
  sortFields: { SEQUENCE: { column: 'sequence', type: 'integer' } },
  defaultOrderBy: [{ field: 'SEQUENCE' }],
  search: ['display_number'],
});
export type OperationMaterialsArgs = Parameters<typeof operationMaterialsList.page>[2];

export const orderMaterialList = defineList({
  name: 'OrderMaterial',
  node: () => OrderMaterial,
  sortFields: { QUANTITY: { column: 'quantity', type: 'numeric' } },
  // The list kit appends id. Its UUIDv7 order matches the nested lines field.
  defaultOrderBy: [],
  search: ['note'],
});
export type OrderMaterialArgs = Parameters<typeof orderMaterialList.page>[2];
