// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatNumber } from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { Button } from '../../../../ui/primitives/button.tsx';
import type { PlanningManualStockQuery } from './manual-stock.graphql.ts';

export type Cursor = { after?: string; before?: string };
export function StockPages({
  connection,
  show,
  label,
}: {
  connection: Pick<PlanningManualStockQuery['planningManualStock'], 'totalCount' | 'pageInfo'>;
  show: (next: Cursor) => void;
  label: string;
}) {
  const formats = usePresentation();
  const { startCursor, endCursor, hasPreviousPage, hasNextPage } = connection.pageInfo;
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 text-sm text-muted-foreground">
      <span role="status">
        {label}: {formatNumber(connection.totalCount, formats)}
      </span>
      {(hasPreviousPage || hasNextPage) && (
        <>
          <Button
            variant="outline"
            disabled={!hasPreviousPage || !startCursor}
            onClick={() => startCursor && show({ before: startCursor })}
          >
            Previous {label.toLowerCase()}
          </Button>
          <Button
            variant="outline"
            disabled={!hasNextPage || !endCursor}
            onClick={() => endCursor && show({ after: endCursor })}
          >
            Next {label.toLowerCase()}
          </Button>
        </>
      )}
    </div>
  );
}
