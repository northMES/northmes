// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { linkEntry } from '@northmes/contracts';
import { formatNumber, formatQuantity } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { PanelTop } from 'lucide-react';
import { type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
import { keepPlantSource } from '../../../../plant-source.ts';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SearchField } from '../../../../ui/components/search-field/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { Label } from '../../../../ui/primitives/label.tsx';
import { OrderArticle } from '../../components/order-article/index.ts';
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

function OrderStatus({ status }: { readonly status: string }) {
  const label = status === 'planned' ? 'Planned' : status === 'released' ? 'Released' : status;
  return <StatusBadge tone="neutral">{label}</StatusBadge>;
}

function OrderQuantity({ order }: { readonly order: BoardOrder }) {
  const presentation = usePresentation();
  return (
    <span className="font-semibold tabular-nums">
      {order.stockUnit
        ? formatQuantity(order.quantity, order.stockUnit, presentation)
        : formatNumber(order.quantity, presentation)}
    </span>
  );
}

function columns(
  data: PlanningBoardQuery | undefined,
  plant: string,
  activeId: string | undefined,
  activeButton: RefObject<HTMLButtonElement | null>,
  inspect: (id: string) => void,
): readonly DataTableColumn<BoardOrder>[] {
  const permissions = data?.coreViewer.plantPermissions ?? [];
  return [
    {
      id: 'order',
      header: 'Order',
      cell: (order) => (
        <a
          className="inline-block min-w-(--nm-order-link-min) max-w-full font-mono wrap-anywhere text-link underline underline-offset-2"
          href={planningLinks.orders.order({ plant, orderId: order.id }, { source: 'plant' }).href}
        >
          {order.number}
        </a>
      ),
    },
    {
      id: 'article',
      header: 'Article',
      cell: (order) => (
        <button
          type="button"
          ref={activeId === order.id ? activeButton : undefined}
          aria-pressed={activeId === order.id}
          onClick={() => inspect(order.id)}
          className="flex min-h-(--nm-target-min) min-w-36 items-center gap-2 text-left hover:underline focus-visible:outline-2 focus-visible:outline-link"
        >
          <span className="sr-only">Inspect order {order.number}: </span>
          <OrderArticle article={order.article} />
          <PanelTop aria-hidden className="size-4 shrink-0 text-link" />
        </button>
      ),
    },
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
    navigate({ to: '.', search: keepPlantSource(search), replace: true, resetScroll: false });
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
  const orders = data?.planningProductionOrderList;
  const [hidden, setHidden] = useState(false);
  const [selection, setSelection] = useState<{ id: string }>();
  const activeButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = orders?.edges.map(({ node }) => node) ?? [];
  const selected = hidden ? undefined : (rows.find((row) => row.id === selection?.id) ?? rows[0]);
  const activeId = selected?.id;
  const orderColumns = useMemo(
    () =>
      columns(data, plant, activeId, activeButton, (id) => {
        setHidden(false);
        setSelection({ id });
      }),
    [data, plant, activeId],
  );
  useEffect(() => {
    if (selection) heading.current?.focus();
  }, [selection]);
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
  const staleNotice =
    loading && selected && state.status === 'ready'
      ? 'Showing previous results while orders load…'
      : undefined;
  useEffect(() => {
    if (!staleNotice) return;
    const timer = setTimeout(() => announce(staleNotice), 500);
    return () => clearTimeout(timer);
  }, [staleNotice]);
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
      meta={
        state.status === 'ready' && (
          <Button variant="outline" aria-expanded={!hidden} onClick={() => setHidden(!hidden)}>
            <PanelTop aria-hidden />
            {hidden ? 'Show details' : 'Hide details'}
          </Button>
        )
      }
      state={state}
      toolbar={
        <div className="flex flex-wrap items-end justify-between gap-3">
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
          <div className="flex flex-wrap gap-2">
            {data?.coreViewer.plantPermissions.includes('planning.productionOrder:read') && (
              <a
                className={buttonVariants({ variant: 'outline' })}
                href={planningLinks.jobOrders({ plant }, { source: 'plant' }).href}
              >
                Plant job orders
              </a>
            )}
            {['core.calendar:read', 'core.equipment:read', 'core.equipmentGroup:read'].every(
              (key) => data?.coreViewer.plantPermissions.includes(key),
            ) && <TimelineLinks />}
          </div>
        </div>
      }
      actions={
        canCreate &&
        plantId && (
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
        )
      }
    >
      <div className="@container">
        <div className="grid gap-4">
          {selected && (
            <section
              aria-label="Selected order"
              aria-busy={loading}
              className="min-w-0 rounded-lg border border-border border-t-4 border-t-link bg-card text-sm"
            >
              <div className="grid gap-4 p-5 @3xl:grid-cols-3">
                <div className="min-w-0">
                  <span className="text-muted-foreground">Selected article</span>
                  <h2
                    tabIndex={-1}
                    ref={heading}
                    className="min-w-0 focus-visible:outline-2 focus-visible:outline-link"
                  >
                    <span className="sr-only">Order {selected.number}: </span>
                    <OrderArticle article={selected.article} detail />
                  </h2>
                </div>
                <dl className="contents wrap-anywhere">
                  <div className="min-w-0 @3xl:border-l @3xl:border-border @3xl:pl-5">
                    <dt className="text-muted-foreground">Order quantity</dt>
                    <dd className="text-2xl">
                      <OrderQuantity order={selected} />
                    </dd>
                  </div>
                  <div className="min-w-0 @3xl:border-l @3xl:border-border @3xl:pl-5">
                    <dt className="text-muted-foreground">Deadline</dt>
                    <dd className="text-xl font-semibold tabular-nums">
                      <OrderDeadline
                        order={selected}
                        rule={data?.planningDeadlineRule}
                        editable={false}
                      />
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="flex flex-wrap items-center gap-3 rounded-b-lg bg-muted px-5 py-2">
                <span className="font-mono font-semibold wrap-anywhere">{selected.number}</span>
                <OrderStatus status={selected.status} />
                {loading ? (
                  <span>{staleNotice}</span>
                ) : (
                  <a
                    className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) items-center text-link underline underline-offset-2"
                    href={
                      planningLinks.orders.order(
                        { plant, orderId: selected.id },
                        { source: 'plant' },
                      ).href
                    }
                  >
                    Open order
                  </a>
                )}
                <Button
                  className="ml-auto"
                  variant="outline"
                  onClick={() => activeButton.current?.focus()}
                >
                  Back to list
                </Button>
              </div>
            </section>
          )}
          <div className="min-w-0 bg-card [&_tr:has(button[aria-pressed=true])]:bg-link/10 [&_tr:has(button[aria-pressed=true])_td:first-child]:border-l-4 [&_tr:has(button[aria-pressed=true])_td:first-child]:border-link">
            <DataTable
              label="Production orders"
              scrollLabel="Production orders, scrolls sideways"
              columns={orderColumns}
              rows={rows}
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
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
