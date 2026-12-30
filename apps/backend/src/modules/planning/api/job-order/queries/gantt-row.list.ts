// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { GanttRow } from '../types/gantt-row.type.ts';

export const ganttRowList = defineList({
  name: 'GanttRow',
  node: () => GanttRow,
  sortFields: {
    NUMBER: { column: 'number', type: 'text' },
    DEADLINE: { column: 'deadline_key', type: 'timestamptz' },
    PRIORITY: { column: 'priority_key', type: 'integer' },
  },
  defaultOrderBy: [{ field: 'NUMBER' }],
  search: ['number'],
});
export type GanttRowArgs = Parameters<typeof ganttRowList.page>[2];
