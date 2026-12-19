// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { OperationEquipment } from '../types/operation-equipment.type.ts';

export const operationEquipmentList = defineList({
  name: 'OperationEquipment',
  node: () => OperationEquipment,
  sortFields: { CODE: { column: 'code', type: 'text' } },
  defaultOrderBy: [{ field: 'CODE' }],
  search: ['code', 'name'],
});
export type EquipmentArgs = Parameters<typeof operationEquipmentList.page>[2];
