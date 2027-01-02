// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { MachineOperation } from '../types/machine-operation.type.ts';

export const machineOperationList = defineList({
  name: 'MachineOperation',
  node: () => MachineOperation,
  sortFields: {
    NAME: { column: 'name', type: 'text' },
    OPERATION: { column: 'operation_number', type: 'integer' },
  },
  defaultOrderBy: [{ field: 'NAME' }, { field: 'OPERATION' }],
  search: ['name'],
});
export type MachineOperationArgs = Parameters<typeof machineOperationList.page>[2];
