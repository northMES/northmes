// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { requestScope } from '../access/request-scope.ts';
import { assignedOperations } from '../routing-record.ts';
import type { CoreContext } from './context.ts';

type Lookup = Pick<CoreContext, 'tx' | 'plantId'>;

function visibleLink(tx: Lookup['tx'], plant: string, id: string) {
  return tx
    .selectFrom('core.operation_tool')
    .where('archived_at', 'is', null)
    .where('scope_id', '=', plant)
    .where('id', '=', id)
    .where('routing_operation_id', 'in', assignedOperations(tx, plant).select('id'));
}

// The link belongs to the plant, but the routing manager acts at its company.
export const operationToolTarget = {
  entity: 'Operation tool',
  async scopeOf(id: string, { tx, plantId }: Lookup) {
    if (!plantId) return undefined;
    requestScope('core.routing:read');
    requestScope('core.article:read');
    requestScope('core.tool:read');
    return (await visibleLink(tx, plantId, id).select('company_id').executeTakeFirst())?.company_id;
  },
  async load(id: string, { tx, plantId }: Lookup) {
    if (!plantId) return undefined;
    return visibleLink(tx, plantId, id)
      .select(['id', 'version', 'company_id as scope_id', 'scope_id as plant', 'tool_id'])
      .forUpdate()
      .executeTakeFirst();
  },
};

export type ToolContext = CoreContext<
  NonNullable<Awaited<ReturnType<typeof operationToolTarget.load>>>
>;
