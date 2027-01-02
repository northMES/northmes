// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatDuration,
  formatNumber,
  formatPlantDate,
  formatPlantDateTime,
  type PlantPresentation,
} from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { usePresentation } from '@northmes/ui';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowDown, ChartNoAxesGantt, Clock, Ellipsis, Eye, PanelTop, Plus } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChoiceMenu } from '../../../../ui/components/choice-menu/index.ts';
import { ColumnsMenu } from '../../../../ui/components/columns-menu/index.ts';
import {
  DataTable,
  type DataTableColumn,
  type DataTableGroup,
} from '../../../../ui/components/data-table/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { isBrowserZone } from '../../../../ui/lib/browser-zone.ts';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../ui/primitives/dropdown-menu.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import { CustomerLink } from '../../components/customer-link/index.ts';
import {
  type ListFilterField,
  OrderListToolbar,
} from '../../components/order-list-toolbar/index.ts';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { timelineLinks } from '../../order-facts.ts';
import {
  groupCountText,
  groupedOrderRows,
  type OrderListRow,
  orderFacets,
  orderListRows,
  orderRowMatches,
  sortedOrderRows,
} from '../../order-list-rows.ts';
import {
  filteredBy,
  groupedBy,
  type OrderGroupKey,
  type OrderListSearch,
  type OrderSortId,
  orderListSearch,
  searchedFor,
  sortedBy,
  sortOf,
  unfiltered,
  urlSearchOf,
  withLateOnly,
} from '../../order-list-search.ts';
import { usePlanningSnapshot } from '../../use-planning-snapshot.ts';
import { statusLabel } from '../gantt/gantt-rows.ts';

/** The id of the search input, where Clear filters moves focus. */
const searchFieldId = 'production-orders-search';
const pageSize = 12;

/** The choices of Group by (design #687, PL3). */
const groupChoices: readonly {
  readonly value: OrderGroupKey | undefined;
  readonly label: string;
}[] = [
  { value: undefined, label: 'No grouping' },
  { value: 'article', label: 'Article' },
  { value: 'customer', label: 'Customer' },
  { value: 'status', label: 'Status' },
  { value: 'deadlineWeek', label: 'Deadline week' },
];

/** What the cells read besides their row. */
interface CellView {
  readonly formats: PlantPresentation;
  readonly dateTime: (instant: number) => string;
  readonly snapshot: GanttSnapshot;
  readonly plant: string;
}

function Article({ row }: { readonly row: OrderListRow }) {
  const { order, stockArticle } = row;
  const name = order.articleName?.text ?? stockArticle?.name;
  const language = useDataLanguage();
  return (
    <>
      <strong
        className="font-semibold"
        lang={name ? (order.articleName?.locale ?? language) : undefined}
      >
        {name ?? order.article}
      </strong>
      {name && (
        <>
          {' '}
          <code className="text-muted-foreground">{stockArticle?.number ?? order.article}</code>
        </>
      )}
    </>
  );
}

function Quantity({ row, formats }: { readonly row: OrderListRow } & Pick<CellView, 'formats'>) {
  return (
    <span className="font-semibold tabular-nums">
      {formatNumber(row.order.quantity, formats)}
      {row.stockArticle?.unit && (
        <>
          {' '}
          <span className="text-sm font-normal text-muted-foreground">{row.stockArticle.unit}</span>
        </>
      )}
    </span>
  );
}

function Deadline({ row, view }: { readonly row: OrderListRow; readonly view: CellView }) {
  const { deadlineMs, deadlineDate } = row.order;
  return (
    <>
      {deadlineMs !== undefined
        ? view.dateTime(deadlineMs)
        : deadlineDate
          ? formatPlantDate(deadlineDate, view.formats)
          : 'Unknown'}
      {row.overdue && (
        <span className="block text-data font-semibold text-destructive">Overdue</span>
      )}
    </>
  );
}

function PlannedEnd({ row, view }: { readonly row: OrderListRow; readonly view: CellView }) {
  if (row.analysis?.plannedEndMs !== undefined) return view.dateTime(row.analysis.plannedEndMs);
  return row.order.status === 'released' ? (
    <StatusBadge tone="warning">Not placed</StatusBadge>
  ) : (
    'Not placed'
  );
}

function OrderPreview({
  row,
  view,
  back,
}: {
  readonly row: OrderListRow;
  readonly view: CellView;
  readonly back: () => void;
}) {
  const { order, analysis } = row;
  return (
    <section
      aria-labelledby="preview-article"
      onKeyDown={(event) => {
        if (event.key === 'Escape') back();
      }}
      className="@container rounded-xl border border-border border-t-4 border-t-link bg-card text-sm text-card-foreground shadow-sm wrap-anywhere tabular-nums"
    >
      <div className="grid items-center gap-4 p-5 @3xl:grid-cols-3 @3xl:gap-6 @3xl:p-6">
        <div>
          <p className="text-muted-foreground">Selected article</p>
          <h2
            id="preview-article"
            tabIndex={-1}
            className="mt-1 scroll-mt-24 text-title tracking-tight [&_code]:mt-1 [&_code]:block [&_code]:text-base"
          >
            <Article row={row} />
          </h2>
        </div>
        <div className="@3xl:border-s @3xl:ps-6">
          <p className="text-muted-foreground">Order quantity</p>
          <div className="my-1 text-2xl tracking-tight">
            <Quantity row={row} formats={view.formats} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <code>{order.number}</code>
            <StatusBadge tone="neutral">{statusLabel(order.status)}</StatusBadge>
          </div>
        </div>
        <div className="@3xl:border-s @3xl:ps-6">
          <p className="text-muted-foreground">Deadline · {view.formats.timeZone}</p>
          <p className="my-1 text-2xl font-semibold tracking-tight">
            <Deadline row={row} view={view} />
          </p>
          {analysis?.late && (
            <StatusBadge tone="destructive" icon={Clock}>
              Late {formatDuration(-analysis.slackElapsedS)}
            </StatusBadge>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-7 gap-y-2 rounded-b-xl bg-muted/60 px-5 py-3 @3xl:px-6">
        {order.operations.length > 0 && (
          <ul aria-label="Operations" className="grid gap-1">
            {order.operations.map((op) => {
              const jobs = order.jobOrders.filter((job) => job.operationId === op.id);
              return (
                <li key={op.id} className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
                  <span>
                    <strong className="font-semibold">{op.name}</strong>{' '}
                    <code className="text-data text-muted-foreground">{op.displayNumber}</code>
                  </span>
                  {jobs.map((job) => (
                    <span key={job.id}>
                      <span className="text-muted-foreground">Placement </span>
                      {jobs.length > 1 && <code>{job.displayNumber} </code>}
                      {job.placement || job.awaitingPlacement ? (
                        (job.equipment ?? 'Unknown')
                      ) : order.status === 'released' ? (
                        <StatusBadge tone="warning">Not placed</StatusBadge>
                      ) : (
                        'Not placed'
                      )}
                    </span>
                  ))}
                  {order.status === 'released' && (
                    <span>
                      <span className="text-muted-foreground">Cycle at release </span>
                      {formatNumber(op.rates.cycleSeconds, view.formats)} s
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <span>
          <span className="me-2 text-muted-foreground">Planned end</span>
          <strong className="font-semibold">
            <PlannedEnd row={row} view={view} />
          </strong>
        </span>
        <Button className="ms-auto" variant="link" onClick={back}>
          Back to list <ArrowDown aria-hidden />
        </Button>
      </div>
    </section>
  );
}

/** The order number, the link to the order's page (IdentifierLink in the design). */
function OrderLink({ row, view }: { readonly row: OrderListRow; readonly view: CellView }) {
  return (
    <Link
      to={timelineLinks(view.snapshot, row.order, view.plant).order}
      className="inline-flex min-h-(--nm-target-min) min-w-(--nm-target-min) max-w-36 shrink-0 items-center font-mono font-semibold text-link underline underline-offset-2 hover:no-underline"
      data-order={row.order.number}
    >
      {row.order.number}
    </Link>
  );
}

/** Open on Gantt and the row menu with Show on board and Open order (PL1). */
function RowActions({ row, view }: { readonly row: OrderListRow; readonly view: CellView }) {
  const links = timelineLinks(view.snapshot, row.order, view.plant);
  return (
    <span className="flex items-center justify-end gap-1">
      <Link to={links.gantt} className={`${buttonVariants({ variant: 'outline' })} h-8 px-2.5`}>
        <ChartNoAxesGantt aria-hidden />
        <span className="sr-only @6xl:not-sr-only">Open on Gantt</span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for order ${row.order.number}`}
            />
          }
        >
          <Ellipsis aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem render={<Link to={links.order} />}>Open order</DropdownMenuItem>
          <DropdownMenuItem render={<Link to={links.board} />}>Show on board</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

/** The columns (design #687, PL1), each reading the snapshot through the view it closes over. */
function columnsOf(
  view: CellView,
  current: string | undefined,
  preview: (row: OrderListRow) => void,
): readonly DataTableColumn<OrderListRow>[] {
  const customerName = (code: string) =>
    view.snapshot.customers?.find((customer) => customer.code === code)?.name ?? code;
  return [
    {
      id: 'order',
      header: 'Order',
      sortable: true,
      cell: (row) => (
        <span className="flex items-center gap-1">
          <OrderLink row={row} view={view} />
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-link pointer-coarse:size-11"
            id={current === row.id ? 'current-order-preview' : undefined}
            aria-label={`Preview order ${row.order.number}`}
            aria-current={current === row.id || undefined}
            onClick={() => preview(row)}
          >
            <Eye aria-hidden />
          </Button>
          {current === row.id && (
            <span className="text-xs font-semibold whitespace-nowrap text-link">Current</span>
          )}
        </span>
      ),
    },
    {
      id: 'article',
      header: 'Article',
      sortable: true,
      cell: (row) => (
        <span className="block min-w-28 max-w-80">
          <Article row={row} />
        </span>
      ),
    },
    {
      id: 'quantity',
      header: 'Quantity',
      numeric: true,
      cell: (row) => <Quantity row={row} formats={view.formats} />,
    },
    {
      id: 'deadline',
      header: 'Deadline',
      sortable: true,
      cell: (row) => (
        <span className="block min-w-28 tabular-nums">
          <Deadline row={row} view={view} />
        </span>
      ),
    },
    {
      id: 'priority',
      header: 'Priority',
      sortable: true,
      numeric: true,
      cell: (row) => <span className="font-mono">{row.order.priority ?? ''}</span>,
    },
    {
      id: 'status',
      header: 'Status',
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone="neutral">{statusLabel(row.order.status)}</StatusBadge>
          {row.analysis?.late && (
            <StatusBadge tone="destructive" icon={Clock}>
              Late {formatDuration(-row.analysis.slackElapsedS)}
            </StatusBadge>
          )}
        </span>
      ),
    },
    {
      id: 'plannedEnd',
      header: 'Planned end',
      sortable: true,
      cell: (row) => (
        <span className="block min-w-28 tabular-nums">
          <PlannedEnd row={row} view={view} />
        </span>
      ),
    },
    {
      id: 'customers',
      header: 'Customers',
      cell: (row) =>
        row.customerCodes.length === 0 ? (
          <span className="text-muted-foreground">Stock order</span>
        ) : (
          row.customerCodes.map((code, index) => (
            <Fragment key={code}>
              {index > 0 && ', '}
              <CustomerLink code={code} name={customerName(code)} />
            </Fragment>
          ))
        ),
    },
    {
      id: 'actions',
      header: 'Actions',
      headerHidden: true,
      cell: (row) => <RowActions row={row} view={view} />,
    },
  ];
}

const columnChoices = [
  { id: 'order', label: 'Order', alwaysShown: true },
  { id: 'article', label: 'Article' },
  { id: 'quantity', label: 'Quantity' },
  { id: 'deadline', label: 'Deadline' },
  { id: 'priority', label: 'Priority' },
  { id: 'status', label: 'Status' },
  { id: 'plannedEnd', label: 'Planned end' },
  { id: 'customers', label: 'Customers' },
] as const;

/** "Sorted by deadline, then priority." for the default sort, else the column and its direction. */
function sortText(sort: { readonly id: OrderSortId; readonly desc: boolean }): string {
  if (sort.id === 'deadline' && !sort.desc) return 'Sorted by deadline, then priority.';
  const header = columnChoices.find((column) => column.id === sort.id)?.label ?? sort.id;
  return `Sorted by ${header.toLowerCase()}, ${sort.desc ? 'descending' : 'ascending'}.`;
}

/**
 * The production orders list (plan 07; design #687, PL1 to PL3): every order of the plant with its
 * article, quantity, deadline, priority, status with Late by, planned end and customers,
 * Open on Gantt and the row menu in every row, the search, Late only, the Status, Article and
 * Customer filters with their counts, Group by and Columns above it. Search, Late only, the
 * filters, the grouping and the sort live in the URL (ADR 0062); the columns and the collapsed
 * groups and row spacing stay local. The page number counts rows, including one occurrence
 * per customer when grouped by customer.
 *
 * G1 supplies a fixed clock. Overdue compares the deadline with that clock, while Late
 * compares the planned finish with the deadline. The example has no article artwork.
 * Stock supplies units; operations supply cycle times only labelled at release for released
 * orders. Placement comes from each job, never from the operation's eligible machines.
 */
export function ProductionOrdersScreen() {
  const { plant } = useShell();
  const presentation = usePresentation();
  const view = orderListSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  const show = (
    {
      page: _previousPage,
      order: _order,
      occurrence: _occurrence,
      details,
      ...next
    }: OrderListSearch,
    page = 1,
  ) =>
    navigate({
      to: '.',
      search: urlSearchOf({
        ...next,
        ...(page > 1 && { page }),
        ...(details && { details: 'hidden' }),
      }),
      replace: true,
    });
  const { snapshot, error, retry } = usePlanningSnapshot();
  const [hiddenColumns, setHiddenColumns] = useState<readonly string[]>([]);
  const [roomy, setRoomy] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const allRows = useMemo(
    () => (snapshot === undefined ? [] : orderListRows(snapshot)),
    [snapshot],
  );
  const sort = sortOf<OrderSortId>(view, 'deadline');
  const rows = useMemo(
    () =>
      sortedOrderRows(
        allRows.filter((row) => orderRowMatches(row, view)),
        sort,
      ),
    [allRows, view, sort],
  );
  const groups = useMemo(
    () =>
      snapshot === undefined || view.group === undefined
        ? undefined
        : groupedOrderRows(rows, view.group, snapshot).map((group) => ({
            ...group,
            // DataTable flattens groups. An order supplying two customers needs a distinct
            // row in each group so selection and keyboard focus stay with the right customer.
            rows: group.rows.map((row) => ({ ...row, id: JSON.stringify([group.id, row.id]) })),
          })),
    [snapshot, rows, view.group],
  );
  const customerName = (code: string) =>
    snapshot?.customers?.find((customer) => customer.code === code)?.name ?? code;
  const labelOf = (key: 'status' | 'article' | 'customer') =>
    key === 'status' ? statusLabel : key === 'customer' ? customerName : (value: string) => value;
  const fields: ListFilterField[] = (
    [
      ['status', 'Status', 'Show orders with these statuses', 'Remove the status filter'],
      ['article', 'Article', 'Show orders of these articles', 'Remove the article filter'],
      ['customer', 'Customer', 'Show orders of these customers', 'Remove the customer filter'],
    ] as const
  ).map(([key, label, heading, remove]) => ({
    key,
    label,
    heading,
    remove,
    values: orderFacets(allRows, view, key, labelOf(key)),
    picked: view[key] ?? [],
  }));

  const cellView = useMemo<CellView | undefined>(() => {
    if (!snapshot) return undefined;
    const formats = { ...presentation, timeZone: snapshot.plant.timeZone };
    const local = isBrowserZone(formats.timeZone);
    return {
      snapshot,
      plant,
      formats,
      dateTime: (instant) =>
        formatPlantDateTime(instant, formats, { zoneName: local ? 'auto' : 'always' }),
    };
  }, [snapshot, plant, presentation]);
  const expanded = view.details !== 'hidden';
  // Page the grouped occurrences before collapsing them. A disclosure must not move
  // other orders to a different page or change a group's total.
  const occurrences = groups?.flatMap((group) => group.rows) ?? rows;
  const pageCount = Math.max(1, Math.ceil(occurrences.length / pageSize));
  // Resolve a shared selection before paging. The same order can supply several customers.
  const copies = (id: string) => occurrences.filter((row) => row.order.id === id);
  const selected = view.order ? copies(view.order)[(view.occurrence ?? 1) - 1] : undefined;
  const page = selected
    ? Math.floor(occurrences.indexOf(selected) / pageSize) + 1
    : Math.min(view.page ?? 1, pageCount);
  const start = (page - 1) * pageSize;
  const pageRows = occurrences.slice(start, start + pageSize);
  const pageIds = new Set(pageRows.map((row) => row.id));
  const pageGroups = groups?.filter((group) => group.rows.some((row) => pageIds.has(row.id)));
  const visibleRows =
    pageGroups?.flatMap((group) =>
      collapsed.has(group.id) ? [] : group.rows.filter((row) => pageIds.has(row.id)),
    ) ?? pageRows;
  const current = view.order ? visibleRows.find((row) => row === selected) : visibleRows[0];
  const temporaryTrigger = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (view.details === 'temporary') {
      temporaryTrigger.current = document.getElementById('current-order-preview');
      return;
    }
    // Browser Back can remove the focused panel and restore a different URL selection.
    const trigger = temporaryTrigger.current;
    temporaryTrigger.current = null;
    if (!expanded && trigger?.isConnected && document.activeElement === document.body) {
      trigger.focus();
    }
  }, [view.details, expanded, current?.id]);
  const panel = (selection: OrderListSearch, replace = false) =>
    navigate({
      to: '.',
      search: urlSearchOf(orderListSearch({ ...view, ...selection })),
      replace,
      resetScroll: false,
    });
  const preview = async (row: OrderListRow) => {
    const occurrence = copies(row.order.id).findIndex((copy) => copy.id === row.id) + 1;
    await panel({
      order: row.order.id,
      occurrence: occurrence > 1 ? occurrence : undefined,
      details: expanded ? undefined : 'temporary',
    });
    document.getElementById('preview-article')?.focus();
  };
  const columns = cellView ? columnsOf(cellView, expanded ? current?.id : undefined, preview) : [];
  const lateCount = rows.filter((row) => row.analysis?.late).length;
  const notPlaced = rows.filter((row) => row.analysis?.plannedEndMs === undefined).length;
  const statusLine = `${[
    `${rows.length} production order${rows.length === 1 ? '' : 's'}`,
    lateCount > 0 ? `${lateCount} late` : undefined,
    notPlaced > 0 ? `${notPlaced} not placed` : undefined,
    view.late === 1 ? 'late only' : undefined,
    pageCount > 1 ? `page ${page} of ${pageCount}` : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(', ')}. ${
    groups === undefined
      ? sortText(sort)
      : `${groups.length} group${groups.length === 1 ? '' : 's'} sorted by ${
          groupChoices.find((choice) => choice.value === view.group)?.label.toLowerCase() ?? ''
        }, orders ${sortText(sort).charAt(0).toLowerCase()}${sortText(sort).slice(1)}`
  }`;
  const announced = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (snapshot === undefined) return;
    if (announced.current !== undefined && announced.current !== statusLine) announce(statusLine);
    announced.current = statusLine;
  }, [snapshot, statusLine]);

  let state: PageState = { status: 'ready' };
  if (snapshot === undefined && error !== undefined) {
    state = { status: 'error', title: 'Could not load production orders', error, onRetry: retry };
  } else if (snapshot === undefined) {
    state = { status: 'loading' };
  } else if (rows.length === 0 && allRows.length > 0) {
    state = {
      status: 'empty',
      title: 'No production orders match these filters',
      description: 'Change or clear the filters to see production orders again.',
      action: (
        <Button
          variant="link"
          onClick={() => {
            show(withLateOnly(unfiltered(searchedFor(view, '')), false));
            document.getElementById(searchFieldId)?.focus();
          }}
        >
          Clear filters
        </Button>
      ),
    };
  } else if (allRows.length === 0) {
    state = {
      status: 'empty',
      title: 'No production orders yet',
      description: 'Choose New production order to create the first order.',
    };
  }
  const tableGroups: DataTableGroup<OrderListRow>[] | undefined = pageGroups?.map((group) => ({
    id: group.id,
    label: group.label,
    count: groupCountText(group, presentation),
    rows: group.rows.filter((row) => pageIds.has(row.id)),
    expanded: !collapsed.has(group.id),
    onExpandedChange: (expanded) =>
      setCollapsed((current) => {
        const next = new Set(current);
        if (expanded) next.delete(group.id);
        else next.add(group.id);
        return next;
      }),
  }));
  return (
    <PageFrame
      title="Production orders"
      meta={
        <>
          {snapshot?.fixture && cellView && (
            <span>
              Example {snapshot.fixture} · {cellView.dateTime(snapshot.nowMs)}
            </span>
          )}
          {snapshot?.erp && cellView && (
            <span className="text-sm text-muted-foreground">
              {snapshot.fixture ? 'Example import: ' : 'ERP data as of '}
              {snapshot.erp.importedAtMs === undefined
                ? 'Unknown'
                : cellView.dateTime(snapshot.erp.importedAtMs)}
            </span>
          )}
          {current && (
            <Button
              variant="outline"
              aria-expanded={expanded}
              onClick={() => panel({ details: expanded ? 'hidden' : undefined }, expanded)}
            >
              <PanelTop aria-hidden />
              {expanded ? 'Hide details' : 'Show details'}
            </Button>
          )}
        </>
      }
      actions={
        <Link
          to={planningLinks.orders.new({ plant }).href}
          className={`${buttonVariants()} max-sm:px-2`}
          aria-label="New production order"
        >
          <Plus aria-hidden />
          <span>
            New<span className="max-sm:hidden"> production order</span>
          </span>
        </Link>
      }
      toolbar={
        <div className="flex min-w-0 flex-col gap-3">
          {expanded && current && cellView && (
            <OrderPreview
              row={current}
              view={cellView}
              back={async () => {
                const trigger = document.getElementById('current-order-preview');
                if (view.details === 'temporary') await panel({ details: 'hidden' }, true);
                trigger?.focus();
              }}
            />
          )}
          <div className="flex flex-wrap items-start gap-2 [&>div:first-child]:min-w-0">
            <OrderListToolbar
              searchId={searchFieldId}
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
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-data text-muted-foreground">
            <p className="font-semibold text-foreground" data-list-status>
              {statusLine}
            </p>
            {snapshot?.fixture && <p>Orders created here stay in this browser tab.</p>}
          </div>
        </div>
      }
      state={state}
    >
      <div
        data-roomy={roomy || undefined}
        className="@container min-w-0 tabular-nums [&_td:not([aria-hidden])]:px-2 [&_td]:py-1.5 data-roomy:[&_td]:py-4 data-roomy:[&_td]:text-base [&_td]:wrap-anywhere [&_th[aria-sort]]:text-link [&_tr:has(#current-order-preview)]:bg-info-subtle [&_td:has(#current-order-preview)]:border-s-4 [&_td:has(#current-order-preview)]:border-link forced-colors:[&_tr:has(#current-order-preview)]:outline-2 forced-colors:[&_tr:has(#current-order-preview)]:-outline-offset-2"
      >
        <DataTable
          label="Production orders"
          scrollLabel="Production orders, scrolls sideways"
          columns={columns}
          rows={pageRows}
          groups={tableGroups}
          getRowId={(row) => row.id}
          hiddenColumns={hiddenColumns}
          headerMenu={
            <>
              <ChoiceMenu
                compact
                label="Group by"
                choices={groupChoices}
                value={view.group}
                onChange={(group) => show(groupedBy(view, group))}
              />
              <ColumnsMenu
                compact
                columns={columnChoices}
                hidden={hiddenColumns}
                onChange={setHiddenColumns}
              />
            </>
          }
          loading={snapshot === undefined}
          sort={sort}
          onSortChange={(next) =>
            show(sortedBy<OrderListSearch, OrderSortId>(view, next, 'deadline'))
          }
          paging={{
            page,
            pageSize,
            totalCount: occurrences.length,
            hasPreviousPage: page > 1,
            hasNextPage: page < pageCount,
            onPrevious: () => show(view, page - 1),
            onNext: () => show(view, page + 1),
          }}
        />
      </div>
    </PageFrame>
  );
}
