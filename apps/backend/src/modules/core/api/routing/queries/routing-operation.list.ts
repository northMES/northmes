// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { RoutingOperation } from '../types/routing-operation.type.ts';

export const routingOperationList = defineList({
  name: 'RoutingOperation',
  node: () => RoutingOperation,
  sortFields: {
    OPERATION_NUMBER: { column: 'operation_number', type: 'integer' },
    NAME: { column: 'name', type: 'text' },
  },
  defaultOrderBy: [{ field: 'OPERATION_NUMBER' }],
  search: ['name'],
});

export type RoutingArgs = Parameters<typeof routingOperationList.page>[2];
