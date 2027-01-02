// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import { formatNumber, formatQuantity } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { usePlantTime, useShell } from '@northmes/web-sdk';
import { Link, useLocation } from '@tanstack/react-router';
import { type ReactNode, useEffect, useState } from 'react';
import { DataTable } from '../../../../ui/components/data-table/index.ts';
import { PageFrame } from '../../../../ui/components/page-frame/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import { remainingQuantity } from '../../split-quantity.ts';
import { CountDialog } from './count-dialog.tsx';
import {
  PlanningManualStockItem,
  type PlanningManualStockItemQuery,
} from './manual-stock-item.graphql.ts';
import { PlanningStockCountHistory } from './stock-count-history.graphql.ts';
import { type Cursor, StockPages } from './stock-pages.tsx';
import { PlanningStockRequirements } from './stock-requirements.graphql.ts';
import type { StockWarehousesQuery } from './stock-warehouses.graphql.ts';

type Warehouse = StockWarehousesQuery['coreWarehouses']['edges'][number]['node'];
type Item = NonNullable<PlanningManualStockItemQuery['planningManualStockItem']>;
type Pair = Pick<Item, 'warehouseId' | 'articleId'>;
const link =
  'inline-flex min-h-(--nm-target-min) items-center text-link underline underline-offset-2';

export function StockDetail({
  warehouse,
  articleId,
  toolbar,
  canCount,
  canReadOrders,
}: {
  warehouse: Warehouse;
  articleId: string;
  toolbar: ReactNode;
  canCount: boolean;
  canReadOrders: boolean;
}) {
  const { plant } = useShell();
  const formats = usePresentation();
  const time = usePlantTime();
  const { q, after, before } = useLocation().search;
  const href = planningLinks.stock({ plant }).href;
  const pair = { warehouseId: warehouse.id, articleId };
  const back = (
    <Link to={href} search={{ warehouseId: warehouse.id, q, after, before }} className={link}>
      Back to Stock
    </Link>
  );
  const { data, error, refetch, loading } = useQuery(PlanningManualStockItem, {
    variables: pair,
    fetchPolicy: 'no-cache',
  });
  const item = data?.planningManualStockItem;
  const [saved, setSaved] = useState(false);
  if (error)
    return (
      <PageFrame
        title="Stock"
        state={{
          status: 'error',
          title: saved ? 'Count saved. Could not refresh stock' : 'Could not load this stock item',
          error,
          onRetry: () => refetch(),
          action: back,
        }}
      >
        {null}
      </PageFrame>
    );
  if (loading && !item)
    return (
      <PageFrame title="Stock" state={{ status: 'loading' }}>
        Loading stock item…
      </PageFrame>
    );
  if (!item)
    return (
      <PageFrame
        title="Stock"
        state={{
          status: 'empty',
          title: 'Stock item unavailable',
          description:
            'Check that the article is active and assigned to this plant and the warehouse is still mapped here.',
          action: back,
        }}
      >
        {null}
      </PageFrame>
    );
  return (
    <PageFrame
      title={item.articleName}
      meta={<span className="font-mono">{item.articleCode}</span>}
      crumbs={[{ label: 'Stock', href }]}
      toolbar={toolbar}
    >
      <div className="grid min-w-0 gap-6">
        <section
          aria-label="Manual stock"
          className="flex flex-wrap items-center justify-between gap-4 rounded-lg border bg-card p-5"
        >
          {loading ? (
            <p>Loading stock item…</p>
          ) : (
            <div className="grid gap-1">
              <h2 className="text-sm font-semibold">Last manual count</h2>
              <p className="text-2xl font-semibold tabular-nums">
                {item.quantity === null
                  ? 'Unknown'
                  : formatQuantity(item.quantity, item.stockUnit, formats)}
              </p>
              <p className="text-sm text-muted-foreground">
                {item.countedAt ? (
                  <time dateTime={item.countedAt}>{time.formatDateTime(item.countedAt)}</time>
                ) : item.version ? (
                  `The last count used a different unit. Count again in ${unitOf(item.stockUnit).symbol}.`
                ) : (
                  `No count recorded in ${unitOf(item.stockUnit).symbol}.`
                )}
              </p>
            </div>
          )}
          {canCount && (
            <CountDialog
              item={item}
              refreshing={loading}
              warehouse={`${warehouse.code}, ${warehouse.name}`}
              refresh={async (confirmed) => {
                setSaved(confirmed);
                await refetch();
              }}
            />
          )}
        </section>
        {saved && <p>Count saved.</p>}
        {!loading && (
          <section aria-label="Count history" className="grid min-w-0 gap-3">
            <h2 className="text-lg font-semibold">Count history</h2>
            <History {...pair} key={item.version} />
          </section>
        )}
        {!loading && canReadOrders && (
          <section aria-label="Projected requirements" className="grid min-w-0 gap-3">
            <h2 className="text-lg font-semibold">Projected requirements</h2>
            <p className="text-sm text-muted-foreground">
              Planned use on unstarted operations. These quantities do not change the count or
              confirm availability.
            </p>
            <Requirements {...pair} stockUnit={item.stockUnit} quantity={item.quantity} />
          </section>
        )}
        <div>{back}</div>
      </div>
    </PageFrame>
  );
}

function useSectionFeedback(name: string, loading: boolean, failed: boolean) {
  useEffect(() => {
    if (failed) announce(`Could not load ${name}.`);
    else if (loading) {
      const timer = setTimeout(() => announce(`Loading ${name}…`), 300);
      return () => clearTimeout(timer);
    }
  }, [name, loading, failed]);
}

function History(pair: Pair) {
  const formats = usePresentation();
  const time = usePlantTime();
  const [cursor, show] = useState<Cursor>({});
  const { data, error, refetch } = useQuery(PlanningStockCountHistory, {
    variables: { ...pair, ...cursor },
    fetchPolicy: 'no-cache',
  });
  const page = data?.planningStockCountHistory;
  useSectionFeedback('count history', !page, !!error);
  if (error)
    return (
      <div>
        Could not load count history.{' '}
        <Button variant="outline" onClick={() => void refetch()}>
          Retry history
        </Button>
      </div>
    );
  if (!page) return <p>Loading count history…</p>;
  if (!page.edges.length)
    return cursor.after || cursor.before ? (
      <Button variant="outline" onClick={() => show({})}>
        Return to latest counts
      </Button>
    ) : (
      <p>No counts yet</p>
    );
  return (
    <>
      <DataTable
        label="Manual counts"
        scrollLabel="Manual counts, scrolls sideways"
        rows={page.edges.map((e) => e.node)}
        getRowId={(row) => row.id}
        columns={[
          { id: 'version', header: 'Version', cell: (r) => formatNumber(r.version, formats) },
          {
            id: 'time',
            header: 'Counted at',
            cell: (r) => <time dateTime={r.countedAt}>{time.formatDateTime(r.countedAt)}</time>,
          },
          {
            id: 'quantity',
            header: 'Count',
            numeric: true,
            cell: (r) => formatQuantity(r.quantity, r.stockUnit, formats),
          },
          {
            id: 'reason',
            header: 'Reason',
            cell: (r) => (
              <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{r.reason}</span>
            ),
          },
        ]}
      />
      <StockPages label="Counts" connection={page} show={show} />
    </>
  );
}

function Requirements({
  stockUnit,
  quantity,
  ...pair
}: Pair & Pick<Item, 'stockUnit' | 'quantity'>) {
  const { plant } = useShell();
  const formats = usePresentation();
  const time = usePlantTime();
  const [cursor, show] = useState<Cursor>({});
  const { data, error, refetch } = useQuery(PlanningStockRequirements, {
    variables: { ...pair, ...cursor },
    fetchPolicy: 'no-cache',
  });
  const page = data?.planningStockRequirements;
  useSectionFeedback('requirements', !page, !!error);
  if (error)
    return (
      <div>
        Could not load requirements.{' '}
        <Button variant="outline" onClick={() => void refetch()}>
          Retry requirements
        </Button>
      </div>
    );
  if (!page) return <p>Loading requirements…</p>;
  if (!page.edges.length)
    return Object.keys(cursor).length ? (
      <Button variant="outline" onClick={() => show({})}>
        Return to first requirements
      </Button>
    ) : (
      <p>No projected requirements</p>
    );
  return (
    <>
      <DataTable
        label="Material requirements"
        scrollLabel="Material requirements, scrolls sideways"
        rows={page.edges.map((e) => e.node)}
        getRowId={(row) => row.id}
        columns={[
          {
            id: 'order',
            header: 'Production order',
            cell: (r) => (
              <Link
                className={link}
                to={planningLinks.orders.order({ plant, orderId: r.orderId }).href}
                search={{ source: 'plant' }}
              >
                {r.orderNumber}
              </Link>
            ),
          },
          { id: 'operation', header: 'Operation', cell: (r) => r.operationNumber },
          {
            id: 'quantity',
            header: 'Required',
            numeric: true,
            cell: (r) => {
              if (!r.stockUnit) return `${formatNumber(r.quantity, formats)} (unit unknown)`;
              const label = formatQuantity(r.quantity, r.stockUnit, formats);
              if (r.stockUnit !== stockUnit) return `${label} (different unit)`;
              if (quantity === null || !remainingQuantity(r.quantity, quantity)) return label;
              return (
                <>
                  {label}
                  <strong className="block">Above last count</strong>
                </>
              );
            },
          },
          {
            id: 'time',
            header: 'Required at',
            cell: (r) => (r.requiredAt ? time.formatDateTime(r.requiredAt) : 'Time unconfirmed'),
          },
        ]}
      />
      <StockPages label="Requirements" connection={page} show={show} />
    </>
  );
}
