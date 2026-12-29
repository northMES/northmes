// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { EyeOff } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { StatusBadge, type StatusTone } from '../../../../ui/components/status-badge/index.ts';
import { formatQuantity } from '../../../../ui/lib/quantity.ts';
import { buttonVariants } from '../../../../ui/primitives/button.tsx';
import { onlyArticleDenied } from '../../order-read-error.ts';
import { type BoardOrder, PlanningBoard, type PlanningBoardQuery } from './board.graphql.ts';
import { OrderDeadline } from './order-deadline.tsx';
import { ReleaseOrderButton } from './release-order-button.tsx';
import { StockOrderDialog } from './stock-order-dialog.tsx';

function TimelineLinks() {
  const { plant } = useShell();
  return (
    <>
      <Link
        className={buttonVariants({ variant: 'outline' })}
        to={planningLinks.gantt({ plant }, { source: 'plant' }).href}
      >
        Plant order Gantt
      </Link>
      <Link
        className={buttonVariants({ variant: 'outline' })}
        to={planningLinks.board({ plant }, { source: 'plant' }).href}
      >
        Plant planning board
      </Link>
    </>
  );
}

/**
 * The words and tone of each status the API returns: Planned as the job table of planning-221
 * draws it, and Released in the tone of a started order. A status without an entry shows as the
 * API sent it.
 */
const statuses: Readonly<Record<string, { readonly label: string; readonly tone: StatusTone }>> = {
  planned: { label: 'Planned', tone: 'info' },
  released: { label: 'Released', tone: 'success' },
};

function OrderStatus({ status }: { readonly status: string }) {
  const { label, tone } = statuses[status] ?? { label: status, tone: 'neutral' };
  return <StatusBadge tone={tone}>{label}</StatusBadge>;
}

/**
 * The article's code and name on one line, as the production orders list of ui-222 LI35 draws
 * them, and LI35's cell state for an article the reader cannot see.
 */
function OrderArticle({ article }: { readonly article: BoardOrder['article'] }) {
  if (article === null) {
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <EyeOff aria-hidden="true" className="size-4 shrink-0" />
        <span className="italic">Article not available to you</span>
      </span>
    );
  }
  return (
    <span>
      <span className="font-mono text-muted-foreground">{article.code}</span> {article.name}
    </span>
  );
}

function columns(
  data: PlanningBoardQuery | undefined,
  plant: string,
): readonly DataTableColumn<BoardOrder>[] {
  const permissions = data?.coreViewer.plantPermissions ?? [];
  const rule = data?.planningDeadlineRule;
  const inherited = rule
    ? `${rule.value === 'startOfDay' ? 'Start of day, 00:00' : 'End of shift'} (${rule.source})`
    : 'Deadline rule unavailable';
  return [
    {
      id: 'order',
      header: 'Order',
      cell: (order) => (
        <a
          className="font-mono text-link underline underline-offset-2"
          href={planningLinks.orders.order({ plant, orderId: order.id }, { source: 'plant' }).href}
        >
          {order.number}
        </a>
      ),
    },
    { id: 'article', header: 'Article', cell: (order) => <OrderArticle article={order.article} /> },
    {
      id: 'quantity',
      header: 'Quantity',
      numeric: true,
      cell: (order) => (
        <span className="font-mono">
          {formatQuantity(order.quantity)}
          {order.stockUnit ? ` ${unitOf(order.stockUnit).symbol}` : ''}
        </span>
      ),
    },
    {
      id: 'deadline',
      header: 'Deadline',
      cell: (order) => (
        <OrderDeadline
          order={order}
          inherited={inherited}
          editable={permissions.includes('planning.productionOrder:update')}
        />
      ),
    },
    {
      id: 'status',
      header: 'Status',
      cell: (order) => (
        <>
          <OrderStatus status={order.status} />
          {order.routingSnapshotStatus === 'missing' && (
            <span className="ml-2 whitespace-normal text-muted-foreground">
              No saved operations. Check the original order records.
            </span>
          )}
        </>
      ),
    },
    {
      id: 'actions',
      header: 'Actions',
      headerHidden: true,
      cell: (order) =>
        permissions.includes('planning.productionOrder:release') ? (
          <ReleaseOrderButton order={order} />
        ) : null,
    },
  ];
}

/**
 * The list of the walking skeleton (E02), which was the board until the board of design D3 took
 * its route: the plant's production orders in the DataTable as the lists of ui-222 draw it, each
 * with its order number, article, quantity, status and Release for a planned order, read from the
 * API. Its page frame gives it the h1, the document title, the breadcrumb in the shell's top bar,
 * and the loading, empty and error states. It keeps the real release path on a route of its own
 * until the board's backend stories wire the board (Krister, 2026-10-21).
 */
export function ReleaseOrdersScreen() {
  const { plant } = useShell();
  const { data, error, refetch } = useQuery(PlanningBoard, { errorPolicy: 'all' });
  const orders = data?.planningProductionOrders;
  const plantId = data?.coreViewer.plants[0]?.plantId;
  const recoveryKey = `northmes.stock-order:${data?.coreViewer.userId}:${plantId}`;
  const canCreate = [
    'planning.productionOrder:create',
    'core.routing:read',
    'core.article:read',
  ].every((key) => data?.coreViewer.plantPermissions.includes(key));
  let state: PageState = { status: 'ready' };
  if (error !== undefined && (orders === undefined || !onlyArticleDenied(error))) {
    state = {
      status: 'error',
      title: 'Could not load the production orders',
      error,
      onRetry: () => refetch(),
    };
  } else if (orders === undefined) {
    state = { status: 'loading' };
  } else if (orders.length === 0) {
    state = {
      status: 'empty',
      title: 'No production orders yet',
      description: 'The production orders of this plant show here once they exist.',
    };
  }
  return (
    <PageFrame
      title="Release orders"
      state={state}
      actions={
        <>
          {data?.coreViewer.plantPermissions.includes('planning.productionOrder:read') && (
            <Link
              className={buttonVariants({ variant: 'outline' })}
              to={planningLinks.jobOrders({ plant }, { source: 'plant' }).href}
            >
              Plant job orders
            </Link>
          )}
          {['core.calendar:read', 'core.equipment:read', 'core.equipmentGroup:read'].every((key) =>
            data?.coreViewer.plantPermissions.includes(key),
          ) && <TimelineLinks />}
          {canCreate && plantId && orders && (
            <StockOrderDialog
              key={recoveryKey}
              recoveryKey={recoveryKey}
              orders={orders}
              refresh={refetch}
            />
          )}
        </>
      }
    >
      <DataTable
        label="Production orders"
        columns={columns(data, plant)}
        rows={orders ?? []}
        getRowId={(order) => order.id}
        loading={orders === undefined}
      />
    </PageFrame>
  );
}
