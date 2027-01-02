// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import { formatNumber, formatQuantity, type Presentation } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { usePlantTime, useShell } from '@northmes/web-sdk';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { OrderArticle } from '../../components/order-article/index.ts';
import { fromAt } from '../../gantt-search.ts';
import { orderPageSearch } from '../../order-page-search.ts';
import { onlyArticleDenied } from '../../order-read-error.ts';
import { savedPlanLabel } from '../../saved-plan-label.ts';
import { canReadTimeline } from '../../timeline-access.ts';
import { usePlanningSearch } from '../../use-planning-search.ts';
import { OrderLinks } from './order-links.tsx';
import { OrderMaterialList } from './order-material-list.tsx';
import { PlantOrderDetails, type PlantOrderDetailsQuery } from './plant-order.graphql.ts';
import { SuppliedCustomerLines } from './supplied-lines.tsx';

type Job = PlantOrderDetailsQuery['planningJobOrders']['edges'][number]['node'];
const units = {
  SECOND: 's',
  MINUTE: 'min',
  PIECES_PER_HOUR: 'pcs/h',
  PIECES_PER_MINUTE: 'pcs/min',
};
const columns = (
  quantity: (value: string) => string,
  formats: Presentation,
): readonly DataTableColumn<Job>[] => [
  { id: 'number', header: 'Job', cell: (job) => job.displayNumber },
  { id: 'name', header: 'Operation', cell: (job) => job.name },
  {
    id: 'operation',
    header: 'Operation status',
    cell: (job) => (
      <>
        {job.operationStatus}
        {job.operation?.isLocked && <span> Hard lock</span>}
      </>
    ),
  },
  { id: 'status', header: 'Job status', cell: (job) => job.status },
  {
    id: 'quantity',
    header: 'Quantity',
    numeric: true,
    cell: (job) => quantity(job.quantity),
  },
  {
    id: 'rate',
    header: 'Cycle at release',
    cell: ({ cycleTimeEntry: entry }) =>
      `${formatNumber(entry.value, formats)} ${units[entry.unit]}`,
  },
  {
    id: 'placement',
    header: 'Placement',
    cell: (job) => (job.equipmentId ? 'Placed' : 'Not placed'),
  },
];

export function PlantOrder({ id }: { readonly id: string }) {
  const { plant } = useShell();
  const formats = usePresentation();
  const time = usePlantTime();
  const { page = 1, after, before, ...orderSearch } = orderPageSearch(usePlanningSearch());
  const navigate = useNavigate();
  const {
    data: current,
    previousData,
    loading,
    error,
    refetch,
  } = useQuery(PlantOrderDetails, {
    variables: { id, after: after ?? null, before: before ?? null },
    fetchPolicy: 'no-cache',
    errorPolicy: 'all',
  });
  // Keep links and material recovery mounted while only the jobs cursor changes.
  const data =
    current ??
    (loading && previousData?.planningProductionOrder?.id === id ? previousData : undefined);
  const order = data?.planningProductionOrder;
  const loadingJobs = !!order && !current && loading;
  useEffect(() => {
    if (loadingJobs) announce('Loading jobs…');
  }, [loadingJobs]);
  const quantity = (value: string) =>
    order?.stockUnit
      ? formatQuantity(value, order.stockUnit, formats)
      : formatNumber(value, formats);
  const delay = order?.lateFacts?.delayS;
  const jobs = data?.planningJobOrders;
  const permissions = data?.coreViewer?.plantPermissions ?? [];
  const rule = data?.planningDeadlineRule;
  const timeline = data?.planningGanttRows?.edges[0]?.node;
  const setup = timeline?.firstSetupStartAt;
  const timelineSearch = {
    source: 'plant',
    order: id,
    ...(setup && formats.timeZone && { from: fromAt(Date.parse(setup), formats.timeZone) }),
  } as const;
  const inherited = rule
    ? `${rule.value === 'startOfDay' ? `Start of day, ${time.formatTime('00:00')}` : 'End of shift'} (${rule.source})`
    : 'Deadline rule unavailable';
  const back = (
    <Link
      to={planningLinks.release({ plant }).href}
      className={buttonVariants({ variant: 'outline' })}
    >
      Back to Release orders
    </Link>
  );
  let state: PageState = { status: 'ready' };
  if (error && (!order || !jobs || !onlyArticleDenied(error)))
    state = { status: 'error', title: 'Could not load the order', error, onRetry: () => refetch() };
  else if (!data) state = { status: 'loading' };
  else if (!order)
    state = {
      status: 'empty',
      description: 'This order does not exist or you cannot see it.',
      action: back,
    };
  const next = jobs?.pageInfo.endCursor;
  const previous = jobs?.pageInfo.startCursor;
  return (
    <PageFrame
      title={order ? `Order ${order.number}` : 'Order'}
      state={state}
      actions={
        order && (
          <>
            {state.status === 'ready' &&
              permissions.includes('planning.productionOrder:update') && (
                <Link
                  to={
                    planningLinks.orders.order.edit({ plant, orderId: id }, { source: 'plant' })
                      .href
                  }
                  className={buttonVariants()}
                >
                  Edit order
                </Link>
              )}
            {back}
          </>
        )
      }
    >
      {state.status === 'ready' && order && jobs && (
        <div className="grid gap-6">
          {timeline?.id === id && canReadTimeline(permissions) && (
            <div className="flex min-w-0 flex-wrap gap-2">
              <Link
                className={buttonVariants({ variant: 'outline' })}
                to={planningLinks.gantt({ plant }, { ...timelineSearch, q: order.number }).href}
              >
                Open on Gantt
              </Link>
              <Link
                className={buttonVariants({ variant: 'outline' })}
                to={planningLinks.board({ plant }, timelineSearch).href}
              >
                Show on board
              </Link>
            </div>
          )}
          <div className="@container min-w-0 overflow-hidden rounded-xl border border-t-4 border-t-link bg-card text-sm">
            <dl className="grid gap-5 p-5 @lg:grid-cols-2 @3xl:grid-cols-3">
              <div className="min-w-0 @lg:col-span-2 @3xl:col-span-1">
                <dt className="text-muted-foreground">Article</dt>
                <dd className="mt-1">
                  <OrderArticle article={order.article} detail />
                </dd>
              </div>
              <div className="min-w-0 @3xl:border-l @3xl:pl-5">
                <dt className="text-muted-foreground">Quantity</dt>
                <dd className="mt-1 wrap-anywhere text-xl font-semibold tabular-nums">
                  {quantity(order.quantity)}
                </dd>
              </div>
              <div className="min-w-0 @lg:border-l @lg:pl-5">
                <dt className="text-muted-foreground">Deadline</dt>
                <dd className="mt-1 wrap-anywhere text-xl font-semibold tabular-nums">
                  {order.deadlineDate
                    ? `${time.formatDate(order.deadlineDate)} ${order.deadlineTime ? time.formatTime(order.deadlineTime) : inherited}`
                    : 'No deadline'}
                </dd>
              </div>
            </dl>
            <dl className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t bg-muted/50 px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-muted-foreground">Priority</dt>
                <dd className="font-medium">{order.priority ?? 'No priority'}</dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-muted-foreground">Status</dt>
                <dd>
                  <StatusBadge tone="neutral">
                    {order.status === 'released' ? 'Released' : 'Planned'}
                  </StatusBadge>
                </dd>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-muted-foreground">Saved plan</dt>
                <dd
                  className={
                    delay != null && delay > 0 ? 'font-semibold text-destructive' : 'font-medium'
                  }
                >
                  {savedPlanLabel(delay)}
                </dd>
              </div>
            </dl>
          </div>
          {permissions.includes('planning.customerOrder:read') && (
            <SuppliedCustomerLines
              showCustomer={permissions.includes('core.customer:read')}
              key={`${id}:${order.version}`}
              orderId={id}
              quantity={quantity}
            />
          )}
          {data && (
            <OrderLinks
              key={order.version}
              order={order}
              editable={permissions.includes('planning.productionOrder:update')}
              reload={() => refetch()}
            />
          )}
          {!current ? (
            <p>Loading jobs…</p>
          ) : order.routingSnapshotStatus === 'pending' ? (
            <p>Release this order to create its jobs.</p>
          ) : order.routingSnapshotStatus === 'missing' ? (
            <p>No saved operations. Check the original order records.</p>
          ) : (
            <>
              <DataTable
                label="Released jobs"
                scrollLabel="Released jobs, scrolls sideways"
                columns={columns(quantity, formats)}
                rows={jobs.edges.map((edge) => edge.node)}
                getRowId={(job) => job.id}
              />
              {(page > 1 || jobs.pageInfo.hasNextPage) && (
                <div className="flex items-center gap-3">
                  <Button
                    variant="outline"
                    disabled={page === 1}
                    onClick={() =>
                      void navigate({
                        to: '.',
                        search: {
                          ...orderSearch,
                          source: 'plant',
                          ...(page > 2 &&
                            previous &&
                            jobs.pageInfo.hasPreviousPage && { page: page - 1, before: previous }),
                        },
                      })
                    }
                  >
                    {page > 2 && (!previous || !jobs.pageInfo.hasPreviousPage)
                      ? 'First jobs'
                      : 'Previous jobs'}
                  </Button>
                  <span>Page {page}</span>
                  <Button
                    variant="outline"
                    disabled={!jobs.pageInfo.hasNextPage || !next}
                    onClick={() => {
                      if (next)
                        void navigate({
                          to: '.',
                          search: { ...orderSearch, source: 'plant', page: page + 1, after: next },
                        });
                    }}
                  >
                    Next jobs
                  </Button>
                </div>
              )}
            </>
          )}
          {order.routingSnapshotStatus === 'recorded' &&
            ['planning.productionOrder:read', 'core.article:read', 'core.warehouse:read'].every(
              (key) => permissions.includes(key),
            ) && (
              <OrderMaterialList
                key={id}
                orderId={id}
                writable={permissions.includes('planning.productionOrder:update')}
              />
            )}
        </div>
      )}
    </PageFrame>
  );
}
