// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Button } from '../../../../ui/primitives/button.tsx';
import type { PlanningCustomerOrdersQuery } from '../../customer-orders.graphql.ts';
export type Cursor = { after?: string; before?: string };
export function OrderPager({
  info,
  change,
}: {
  info: PlanningCustomerOrdersQuery['planningCustomerOrders']['pageInfo'] | undefined;
  change: (cursor: Cursor) => void;
}) {
  if (!info || (!info.hasPreviousPage && !info.hasNextPage)) return null;
  return (
    <div className="flex gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={!info.hasPreviousPage}
        onClick={() => change(info.startCursor ? { before: info.startCursor } : {})}
      >
        Previous
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={!info.hasNextPage}
        onClick={() => change(info.endCursor ? { after: info.endCursor } : {})}
      >
        Next
      </Button>
    </div>
  );
}
