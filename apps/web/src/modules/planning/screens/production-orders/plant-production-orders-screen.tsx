// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatDuration,
  formatNumber,
  formatPlantDate,
  formatPlantDateTime,
  formatPlantTime,
  formatQuantity,
} from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Eye, PanelTop, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Temporal } from 'temporal-polyfill';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { OrderArticle } from '../../components/order-article/index.ts';
import { OrderListToolbar } from '../../components/order-list-toolbar/index.ts';
import {
  filteredBy,
  type OrderListSearch,
  type OrderSortId,
  orderListSearch,
  searchedFor,
  sortedBy,
  unfiltered,
  urlSearchOf,
  withLateOnly,
} from '../../order-list-search.ts';
import { statusLabel } from '../gantt/gantt-rows.ts';
import { plantOrderList } from './plant-order-list.ts';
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
  const navigate = useNavigate();
  const view = orderListSearch(useSearch({ strict: false }));
  const setView = (next: OrderListSearch, replace = true) =>
    navigate({
      to: '.',
      search: urlSearchOf(orderListSearch({ ...next, source: 'plant' })),
      replace,
      resetScroll: false,
    });
  const show = (next: OrderListSearch, page = 1) =>
    setView({ ...next, page, order: undefined, details: next.details ? 'hidden' : undefined });
  const can = (permission: string) => data?.permissions.includes(permission) ?? false;
  const canCreate = [
    'planning.productionOrder:create',
    'core.routing:read',
    'core.article:read',
  ].every(can);
  const [, tick] = useState(0);
  const now = Date.now() + (data?.clockOffset ?? 0);
  useEffect(() => {
    if (!data?.rows.length) return;
    const midnight = Temporal.Instant.fromEpochMilliseconds(now)
      .toZonedDateTimeISO(formats.timeZone)
      .add({ days: 1 })
      .startOfDay().epochMilliseconds;
    let next = midnight;
    for (const row of data.rows) {
      if (!row.lateFacts?.deadlineAt) continue;
      const deadline = Date.parse(row.lateFacts.deadlineAt);
      if (deadline >= now) next = Math.min(next, deadline + 1);
    }
    const timer = setTimeout(
      () => tick((value) => value + 1),
      Math.max(1, next - Date.now() - data.clockOffset),
    );
    return () => clearTimeout(timer);
  }, [data, formats.timeZone, now]);
  const { rows, fields, overdue, sort } = plantOrderList(
    data?.rows ?? [],
    view,
    formats.timeZone,
    can('core.article:read'),
    now,
  );
  const pageSize = 12;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const selected = view.order ? rows.findIndex((row) => row.id === view.order) : -1;
  const page =
    selected >= 0 ? Math.floor(selected / pageSize) + 1 : Math.min(view.page ?? 1, pages);
  const visible = rows.slice((page - 1) * pageSize, page * pageSize);
  const current = view.order ? rows[selected] : visible[0];
  const expanded = view.details !== 'hidden';
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [roomy, setRoomy] = useState(false);
  const back = async () => {
    if (view.details === 'temporary') await setView({ ...view, details: 'hidden' });
    trigger.current?.focus();
  };
  const late = rows.filter((row) => row.lateFacts?.late).length;
  const unplaced = rows.filter((row) => row.lateFacts && !row.lateFacts.plannedEndAt).length;
  const count = [
    `${rows.length} production order${rows.length === 1 ? '' : 's'}`,
    late && `${late} late`,
    unplaced && `${unplaced} not placed`,
    pages > 1 && `page ${page} of ${pages}`,
  ]
    .filter(Boolean)
    .join(', ');
  const hasOrders = !!data?.rows.length;
  const unavailable =
    hasOrders && view.order && !current
      ? 'The selected order is unavailable in this list.'
      : undefined;
  useEffect(() => {
    if (unavailable) announce(unavailable);
  }, [unavailable]);
  useEffect(() => {
    if (hasOrders) announce(count);
  }, [hasOrders, count]);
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
    <span className="inline-flex flex-wrap gap-1">
      <StatusBadge tone="neutral">{statusLabel(order.status)}</StatusBadge>
      {order.lateFacts?.late && (
        <StatusBadge tone="destructive">
          Late{order.lateFacts.delayS != null && ` ${formatDuration(order.lateFacts.delayS)}`}
        </StatusBadge>
      )}
    </span>
  );
  const deadline = (order: PlantOrder) =>
    order.lateFacts?.deadlineAt
      ? formatPlantDateTime(order.lateFacts.deadlineAt, formats)
      : order.deadlineDate
        ? `${formatPlantDate(order.deadlineDate, formats)} ${order.deadlineTime ? formatPlantTime(order.deadlineTime, formats) : '(unresolved)'}`
        : 'No deadline';
  const columns: DataTableColumn<PlantOrder>[] = [
    {
      id: 'article',
      header: 'Article',
      sortable: can('core.article:read'),
      cell: (order) => (
        <span className="flex items-center gap-2 min-w-44">
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-link pointer-coarse:size-11"
            ref={current === order ? trigger : undefined}
            aria-current={(expanded && current === order) || undefined}
            aria-label={`Preview order ${order.number}`}
            onClick={async () => {
              await setView(
                {
                  ...view,
                  order: order.id,
                  details: view.details ? 'temporary' : undefined,
                },
                false,
              );
              heading.current?.focus();
            }}
          >
            <Eye aria-hidden />
          </Button>
          <OrderArticle article={order.article} />
        </span>
      ),
    },
    {
      id: 'order',
      header: 'Order',
      sortable: true,
      cell: (order) => (
        <Link
          className="inline-flex min-h-(--nm-target-min) items-center font-mono text-link underline"
          to={href(order)}
        >
          {order.number}
        </Link>
      ),
    },
    { id: 'quantity', header: 'Quantity', numeric: true, cell: quantity },
    {
      id: 'deadline',
      header: 'Deadline',
      sortable: true,
      cell: (order) => (
        <span className="block min-w-28">
          {deadline(order)}
          {overdue(order) && <strong className="block text-destructive">Overdue</strong>}
        </span>
      ),
    },
    {
      id: 'priority',
      header: 'Priority',
      sortable: true,
      numeric: true,
      cell: (order) => order.priority ?? '—',
    },
    { id: 'status', header: 'Status', cell: status },
    {
      id: 'plannedEnd',
      header: 'Planned end',
      sortable: true,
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
  else if (!data.rows.length)
    state = {
      status: 'empty',
      title: 'No production orders yet',
      description: 'Orders for this plant will appear here.',
    };
  else if (!rows.length)
    state = {
      status: 'empty',
      title: 'No matching production orders',
      description: 'Change the search or filters to see other orders.',
      action: <Button onClick={() => show({})}>Reset search and filters</Button>,
    };
  return (
    <PageFrame
      title="Production orders"
      meta={
        current && (
          <Button
            variant="outline"
            aria-expanded={expanded}
            onClick={() => setView({ ...view, details: expanded ? 'hidden' : undefined })}
          >
            <PanelTop aria-hidden />
            {expanded ? 'Hide details' : 'Show details'}
          </Button>
        )
      }
      actions={
        canCreate && (
          <Link
            to={planningLinks.orders.new({ plant }, { source: 'plant' }).href}
            className={buttonVariants()}
            aria-label="New production order"
          >
            <Plus aria-hidden />
            <span>
              New<span className="max-sm:hidden"> production order</span>
            </span>
          </Link>
        )
      }
      state={state}
      toolbar={
        data &&
        data.rows.length > 0 && (
          <div className="flex min-w-0 flex-col gap-3">
            {unavailable && <p>{unavailable}</p>}
            {expanded && current && (
              <section
                aria-label="Selected order"
                onKeyDown={(event) => {
                  if (event.key === 'Escape') void back();
                }}
                className="@container rounded-xl border border-border border-t-4 border-t-link bg-card text-sm shadow-sm wrap-anywhere tabular-nums"
              >
                <div className="grid items-center gap-4 p-5 @3xl:grid-cols-3 @3xl:gap-6 @3xl:p-6">
                  <div>
                    <p className="text-muted-foreground">Selected article</p>
                    <h2
                      className="mt-1 scroll-mt-24 focus-visible:outline-2 focus-visible:outline-link"
                      tabIndex={-1}
                      ref={heading}
                    >
                      <span className="sr-only">Order {current.number}: </span>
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
                  <Link
                    to={href(current)}
                    className="inline-flex min-h-(--nm-target-min) items-center text-link underline"
                  >
                    Open order
                  </Link>
                  <Button variant="outline" className="ms-auto" onClick={back}>
                    Back to list
                  </Button>
                </div>
              </section>
            )}
            <div className="flex flex-wrap items-start gap-2 [&>div:first-child]:min-w-0">
              <OrderListToolbar
                searchId="production-orders-search"
                searchLabel="Search production orders"
                q={view.q ?? ''}
                onSearch={(q) => show(searchedFor(view, q))}
                lateOnly={view.late === 1}
                onLateOnlyChange={(on) => show(withLateOnly(view, on))}
                fields={fields}
                onFilterChange={(key, values) => show(filteredBy(view, key, values))}
                onClearFilters={() => show(unfiltered(view))}
              />
              <div className="flex items-center gap-2 text-sm">
                <label htmlFor="order-deadline">Deadline</label>
                <NativeSelect
                  id="order-deadline"
                  value={view.due ?? ''}
                  onChange={(event) =>
                    show(orderListSearch({ ...view, due: event.currentTarget.value }))
                  }
                >
                  <NativeSelectOption value="">All deadlines</NativeSelectOption>
                  <NativeSelectOption value="overdue">Overdue</NativeSelectOption>
                  <NativeSelectOption value="today">Due today</NativeSelectOption>
                  <NativeSelectOption value="tomorrow">Due tomorrow</NativeSelectOption>
                </NativeSelect>
              </div>
              <div className="ms-auto flex items-center gap-2 text-sm">
                <label htmlFor="order-density">Rows</label>
                <NativeSelect
                  id="order-density"
                  value={roomy ? 'roomy' : 'compact'}
                  onChange={(event) => setRoomy(event.currentTarget.value === 'roomy')}
                >
                  <NativeSelectOption value="compact">Compact</NativeSelectOption>
                  <NativeSelectOption value="roomy">Roomy</NativeSelectOption>
                </NativeSelect>
              </div>
            </div>
            <p className="text-data font-semibold" data-list-status>
              {count}
            </p>
          </div>
        )
      }
    >
      <div
        data-roomy={roomy || undefined}
        className="min-w-0 tabular-nums [&_td]:px-2 [&_td]:py-1.5 data-roomy:[&_td]:py-4 data-roomy:[&_td]:text-base [&_td]:wrap-anywhere [&_tr:has(button[aria-current=true])]:bg-info-subtle [&_td:has(button[aria-current=true])]:border-s-4 [&_td:has(button[aria-current=true])]:border-link"
      >
        <DataTable
          label="Production orders"
          scrollLabel="Production orders, scrolls sideways"
          columns={columns}
          rows={visible}
          sort={sort}
          onSortChange={(next) => show(sortedBy<OrderListSearch, OrderSortId>(view, next, 'order'))}
          paging={{
            page,
            pageSize,
            totalCount: data ? rows.length : undefined,
            hasNextPage: page < pages,
            hasPreviousPage: page > 1,
            onNext: () => show(view, page + 1),
            onPrevious: () => show(view, page - 1),
          }}
          getRowId={(row) => row.id}
          loading={!data}
        />
      </div>
    </PageFrame>
  );
}
