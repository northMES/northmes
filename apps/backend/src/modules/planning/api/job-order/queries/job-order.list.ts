// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { JobOrder } from '../types/job-order.type.ts';

export const jobOrderList = defineList({
  name: 'JobOrder',
  node: () => JobOrder,
  sortFields: {
    SEQUENCE: { column: 'sequence', type: 'integer' },
    NAME: { column: 'name', type: 'text' },
    START: { column: 'start_key', type: 'timestamptz' },
    END: { column: 'end_key', type: 'timestamptz' },
    EQUIPMENT: { column: 'machine_key', type: 'text' },
    START_DAY: { column: 'day_key', type: 'text' },
    DEADLINE: { column: 'deadline_key', type: 'timestamptz' },
    PLANNED_END: { column: 'planned_end_key', type: 'timestamptz' },
    DELAY: { column: 'delay_key', type: 'numeric' },
    NUMBER: { column: 'display_number', type: 'text' },
  },
  defaultOrderBy: [{ field: 'SEQUENCE' }],
  search: ['display_number', 'name', 'order_number', 'article_code', 'article_name'],
});
export type JobOrderArgs = Parameters<typeof jobOrderList.page>[2];
