// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatNumber } from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { useEffect } from 'react';
import { announce } from '../../../../ui/lib/announce.ts';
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
  const total = `${label}: ${formatNumber(connection.totalCount, formats)}`;
  useEffect(() => {
    announce(total);
  }, [total]);
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 text-sm text-muted-foreground">
      <span>{total}</span>
      {(hasPreviousPage || hasNextPage) && (
        <>
          <Button
            variant="outline"
            disabled={!hasPreviousPage || !startCursor}
            onClick={() => {
              if (!startCursor) return;
              announce(`Loading previous ${label.toLowerCase()}…`);
              show({ before: startCursor });
            }}
          >
            Previous {label.toLowerCase()}
          </Button>
          <Button
            variant="outline"
            disabled={!hasNextPage || !endCursor}
            onClick={() => {
              if (!endCursor) return;
              announce(`Loading next ${label.toLowerCase()}…`);
              show({ after: endCursor });
            }}
          >
            Next {label.toLowerCase()}
          </Button>
        </>
      )}
    </div>
  );
}
