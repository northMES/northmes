// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { OperationTool } from '../types/operation-tool.type.ts';

export const operationToolList = defineList({
  name: 'OperationTool',
  node: () => OperationTool,
  sortFields: {
    CODE: { column: 'code', type: 'text' },
    ARTICLE: { column: 'article_number', type: 'text' },
    OPERATION: { column: 'operation_number', type: 'integer' },
  },
  defaultOrderBy: [{ field: 'ARTICLE' }, { field: 'OPERATION' }, { field: 'CODE' }],
  search: ['code', 'name'],
});
export type ToolArgs = Parameters<typeof operationToolList.page>[2];
