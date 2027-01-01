// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatNumber,
  formatPlantDate,
  formatPlantDateTime,
  formatPlantTime,
  formatQuantity,
} from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link } from '@tanstack/react-router';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { OrderArticle } from '../../components/order-article/index.ts';
import type { PlantOrder } from './plant-production-orders.graphql.ts';
import { usePlantOrders } from './use-plant-orders.ts';

export function PlantProductionOrdersScreen() {
  const { plant } = useShell();
  return <PlantOrders key={plant} plant={plant} />;
}

function PlantOrders({ plant }: { plant: string }) {
  const { data, error, load } = usePlantOrders();
  const presentation = usePresentation();
  const formats = { ...presentation, timeZone: presentation.timeZone ?? 'UTC' };
  const rows = data?.rows ?? [];
  const current = rows[0];
  const href = (order: PlantOrder) =>
    planningLinks.orders.order({ plant, orderId: order.id }, { source: 'plant' }).href;
  const quantity = (order: PlantOrder) => (
    <strong className="font-semibold tabular-nums">
      {order.stockUnit
        ? formatQuantity(order.quantity, order.stockUnit, formats)
        : formatNumber(order.quantity, formats)}
    </strong>
  );
  const status = (order: PlantOrder) => (
    <StatusBadge tone="neutral">
      {order.status === 'planned'
        ? 'Planned'
        : order.status === 'released'
          ? 'Released'
          : order.status}
    </StatusBadge>
  );
  const deadline = (order: PlantOrder) =>
    order.lateFacts?.deadlineAt
      ? formatPlantDateTime(order.lateFacts.deadlineAt, formats)
      : order.deadlineDate
        ? `${formatPlantDate(order.deadlineDate, formats)} ${order.deadlineTime ? formatPlantTime(order.deadlineTime, formats) : '(unresolved)'}`
        : 'No deadline';
  const columns: DataTableColumn<PlantOrder>[] = [
    { id: 'article', header: 'Article', cell: (order) => <OrderArticle article={order.article} /> },
    {
      id: 'order',
      header: 'Order',
      cell: (order) => (
        <Link className="font-mono text-link underline" to={href(order)}>
          {order.number}
        </Link>
      ),
    },
    { id: 'quantity', header: 'Quantity', numeric: true, cell: quantity },
    { id: 'deadline', header: 'Deadline', cell: deadline },
    { id: 'priority', header: 'Priority', numeric: true, cell: (order) => order.priority ?? '—' },
    { id: 'status', header: 'Status', cell: status },
    {
      id: 'plannedEnd',
      header: 'Planned end',
      cell: (order) =>
        order.lateFacts?.plannedEndAt
          ? formatPlantDateTime(order.lateFacts.plannedEndAt, formats)
          : order.lateFacts
            ? 'Not placed'
            : 'Unknown',
    },
  ];
  let state: PageState = { status: 'ready' };
  if (error)
    state = { status: 'error', title: 'Could not load production orders', error, onRetry: load };
  else if (!data) state = { status: 'loading' };
  else if (!rows.length)
    state = {
      status: 'empty',
      title: 'No production orders yet',
      description: 'Orders for this plant will appear here.',
    };
  return (
    <PageFrame
      title="Production orders"
      state={state}
      toolbar={
        current && (
          <section
            aria-label="Selected order"
            className="@container rounded-xl border border-border border-t-4 border-t-link bg-card text-sm shadow-sm wrap-anywhere tabular-nums"
          >
            <div className="grid items-center gap-4 p-5 @3xl:grid-cols-3 @3xl:gap-6 @3xl:p-6">
              <div>
                <p className="text-muted-foreground">Selected article</p>
                <h2 className="mt-1">
                  <OrderArticle article={current.article} detail />
                </h2>
              </div>
              <div className="@3xl:border-s @3xl:ps-6">
                <p className="text-muted-foreground">Order quantity</p>
                <div className="my-1 text-2xl">{quantity(current)}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <code>{current.number}</code>
                  {status(current)}
                </div>
              </div>
              <div className="@3xl:border-s @3xl:ps-6">
                <p className="text-muted-foreground">Deadline · {formats.timeZone}</p>
                <p className="my-1 text-2xl font-semibold">{deadline(current)}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 rounded-b-xl bg-muted/60 px-5 py-3">
              <Link to={href(current)} className="text-link underline">
                Open order
              </Link>
            </div>
          </section>
        )
      }
    >
      <DataTable
        label="Production orders"
        scrollLabel="Production orders, scrolls sideways"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        loading={!data}
      />
    </PageFrame>
  );
}
