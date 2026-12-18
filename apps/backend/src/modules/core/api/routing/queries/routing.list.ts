// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineList } from '@northmes/sdk/lists';
import { Routing } from '../types/routing.type.ts';

export const routingList = defineList({
  name: 'Routing',
  node: () => Routing,
  sortFields: { ARTICLE_NUMBER: { column: 'code', type: 'text' } },
  defaultOrderBy: [{ field: 'ARTICLE_NUMBER' }],
  search: ['code', 'name'],
});
export type RegisterArgs = Parameters<typeof routingList.page>[2];
