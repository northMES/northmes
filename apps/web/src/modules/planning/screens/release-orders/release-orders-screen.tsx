// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { linkEntry } from '@northmes/contracts';
import { formatNumber, formatQuantity } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { EyeOff } from 'lucide-react';
import { useEffect, useId, useMemo, useRef } from 'react';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { StatusBadge, type StatusTone } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { Label } from '../../../../ui/primitives/label.tsx';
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

function OrderQuantity({ order }: { readonly order: BoardOrder }) {
  const presentation = usePresentation();
  return (
    <span className="font-mono">
      {order.stockUnit
        ? formatQuantity(order.quantity, order.stockUnit, presentation)
        : formatNumber(order.quantity, presentation)}
    </span>
  );
}

function columns(
  data: PlanningBoardQuery | undefined,
  plant: string,
): readonly DataTableColumn<BoardOrder>[] {
  const permissions = data?.coreViewer.plantPermissions ?? [];
  return [
    {
      id: 'order',
      header: 'Order',
      cell: (order) => (
        <a
          className="inline-block max-w-full font-mono wrap-anywhere text-link underline underline-offset-2"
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
      cell: (order) => <OrderQuantity order={order} />,
    },
    {
      id: 'deadline',
      header: 'Deadline',
      cell: (order) => (
        <OrderDeadline
          order={order}
          rule={data?.planningDeadlineRule}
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

export function ReleaseOrdersScreen() {
  const { plant } = useShell();
  // Previous reads and stock order recovery belong to this plant only.
  return <PlantReleaseOrders key={plant} plant={plant} />;
}

function PlantReleaseOrders({ plant }: { readonly plant: string }) {
  const navigate = useNavigate();
  const searchId = useId();
  const searchLabel = 'Search by order number';
  const searchInput = useRef<HTMLInputElement>(null);
  const {
    q,
    page = 1,
    after,
    before,
  } = linkEntry(planningLinks.release).search(useSearch({ strict: false }));
  const show = (search: Record<string, unknown>) =>
    navigate({ to: '.', search, replace: true, resetScroll: false });
  const firstPage = (value?: string) => show(value ? { q: value } : {});
  const {
    data: current,
    previousData,
    loading,
    error,
    refetch,
  } = useQuery(PlanningBoard, {
    variables: {
      ...(q && { search: q }),
      ...(after && { after }),
      ...(before && { before, last: 25 }),
    },
    errorPolicy: 'all',
    fetchPolicy: 'network-only',
    // A recovery refresh must read after creation, even if the same page is still loading.
    context: { queryDeduplication: false },
  });
  const data = current ?? (loading ? previousData : undefined);
  // Replacing cell renderers on a format refresh would unmount an open editor.
  const orderColumns = useMemo(() => columns(data, plant), [data, plant]);
  const orders = data?.planningProductionOrderList;
  const next = orders?.pageInfo.hasNextPage && orders.pageInfo.endCursor;
  const previous = orders?.pageInfo.hasPreviousPage && orders.pageInfo.startCursor;
  // Keep the confirmation mounted if the list refresh fails. Only current permissions
  // can enable a new submission.
  const viewer = data?.coreViewer ?? previousData?.coreViewer;
  const plantId = viewer?.plants[0]?.plantId;
  const recoveryKey = `northmes.stock-order:${viewer?.userId}:${plantId}`;
  const canCreate = [
    'planning.productionOrder:create',
    'core.routing:read',
    'core.article:read',
  ].every((key) => viewer?.plantPermissions.includes(key));
  const stalePage =
    page > 1 &&
    !loading &&
    (hasErrorCode(error, 'core.list.invalid_cursor') ||
      (orders !== undefined &&
        orders !== null &&
        (orders.edges.length === 0 || (page - 1) * 25 + orders.edges.length > orders.totalCount)));
  let state: PageState = { status: 'ready' };
  if (stalePage) {
    state = {
      status: 'empty',
      title: 'This page of results is out of date',
      description:
        'The rows changed since this link was made, so this page can no longer be found.',
      action: (
        <Button
          onClick={() => {
            searchInput.current?.focus();
            firstPage(q);
          }}
        >
          Go to the first page
        </Button>
      ),
    };
  } else if (error !== undefined && (orders === undefined || !onlyArticleDenied(error))) {
    state = {
      status: 'error',
      title: 'Could not load the production orders',
      error,
      onRetry: () => refetch(),
    };
  } else if (orders === undefined || (loading && orders.totalCount === 0)) {
    state = { status: 'loading' };
  } else if (orders.totalCount === 0) {
    state = {
      status: 'empty',
      title: q ? 'No matching production orders' : 'No production orders yet',
      description: q
        ? 'Try another order number or clear the search.'
        : 'The production orders of this plant show here once they exist.',
    };
  }
  const result =
    !loading && !stalePage && state.status !== 'error' && orders
      ? `${orders.totalCount} matching production orders. Page ${page}.`
      : undefined;
  useEffect(() => {
    if (result) announce(result);
  }, [result]);
  return (
    <PageFrame
      title="Release orders"
      state={state}
      toolbar={
        <div className="grid w-full max-w-sm gap-2">
          <Label htmlFor={searchId}>{searchLabel}</Label>
          <SearchField
            id={searchId}
            label={searchLabel}
            inputRef={searchInput}
            value={q ?? ''}
            onSearch={firstPage}
          />
        </div>
      }
      actions={
        <>
          {data?.coreViewer.plantPermissions.includes('planning.productionOrder:read') && (
            <a
              className={buttonVariants({ variant: 'outline' })}
              href={planningLinks.jobOrders({ plant }, { source: 'plant' }).href}
            >
              Plant job orders
            </a>
          )}
          {['core.calendar:read', 'core.equipment:read', 'core.equipmentGroup:read'].every((key) =>
            data?.coreViewer.plantPermissions.includes(key),
          ) && <TimelineLinks />}
          {canCreate && plantId && (
            <StockOrderDialog
              key={recoveryKey}
              recoveryKey={recoveryKey}
              listAvailable={!!orders && state.status !== 'error'}
              focusSearch={() => searchInput.current?.focus()}
              refresh={async () => {
                const result = await refetch();
                if (result.error && !onlyArticleDenied(result.error)) throw result.error;
              }}
            />
          )}
        </>
      }
    >
      <DataTable
        label="Production orders"
        columns={orderColumns}
        rows={orders?.edges.map(({ node }) => node) ?? []}
        getRowId={(order) => order.id}
        loading={state.status === 'loading'}
        stale={loading && state.status === 'ready'}
        paging={{
          page,
          pageSize: 25,
          totalCount: orders?.totalCount,
          hasPreviousPage: !loading && !!previous,
          hasNextPage: !loading && !!next,
          onPrevious: () => {
            if (page <= 2) firstPage(q);
            else if (previous) show({ q, page: page - 1, before: previous });
          },
          onNext: () => {
            if (next) show({ q, page: page + 1, after: next });
          },
        }}
      />
    </PageFrame>
  );
}
