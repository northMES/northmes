// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useQuery } from '@apollo/client/react';
import { unitOf } from '@northmes/contracts';
import { formatPlantDateTime } from '@northmes/contracts/format';
import { planningLinks } from '@northmes/planning-contracts';
import { useShell } from '@northmes/web-sdk';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, type DataTableColumn } from '../../../../ui/components/data-table/index.ts';
import { DetailTabs } from '../../../../ui/components/detail-tabs/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { SelectField } from '../../../../ui/components/select-field/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { formatQuantity } from '../../../../ui/lib/quantity.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { frameRefresh } from '../../board-refresh.ts';
import { OrderListToolbar } from '../../components/order-list-toolbar/index.ts';
import { plantJobsSearch } from '../../job-orders-search.ts';
import { sortOf } from '../../order-list-search.ts';
import { machinesAt } from '../../plant-timeline.ts';
import { savedPlanLabel } from '../../saved-plan-label.ts';
import { plantDateOf } from '../../timeline/time-scale.ts';
import { useBoardRefresh } from '../../use-board-refresh.ts';
import { SavedLateFacts } from './job-orders-late-facts.tsx';
import { PlantJobAccess } from './plant-job-access.graphql.ts';
import { PlantJobPage, type PlantJobPageQuery } from './plant-jobs.graphql.ts';
import { PlantWorkload } from './plant-workload.tsx';

type Job = PlantJobPageQuery['planningJobOrders']['edges'][number]['node'];
type Machines = Awaited<ReturnType<typeof machinesAt>>;
const statuses = ['planned', 'active', 'paused', 'finished', 'cancelled'];
const sortFields = {
  start: 'START',
  job: 'NUMBER',
  sequence: 'SEQUENCE',
  name: 'NAME',
  deadline: 'DEADLINE',
  plannedEnd: 'PLANNED_END',
  lateBy: 'DELAY',
} as const;
const label = (status: string) => status.charAt(0).toUpperCase() + status.slice(1);

/** Capture the event cursor before reading a page, including jobs outside the board's dates. */
export function PlantJobs() {
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const view = plantJobsSearch(search);
  const access = useJobAccess();
  const permissions: readonly string[] = access.data?.coreViewer.plantPermissions ?? [];
  const cursor = access.data?.planningBoardChanges.cursor;
  const jobs = <JobList access={access} />;
  if (
    cursor === undefined ||
    !['planning.productionOrder:read', 'core.calendar:read', 'core.equipment:read'].every((key) =>
      permissions.includes(key),
    )
  )
    return jobs;
  const change = (week?: string, tab = 'workload') =>
    void navigate({
      to: '.',
      search: {
        ...view,
        ...(search.view === 'table' && { view: 'table' }),
        tab: tab === 'workload' ? 'workload' : undefined,
        week,
      },
    });
  return (
    <DetailTabs
      label="Job orders"
      value={view.tab ?? 'jobs'}
      onValueChange={(tab) => change(view.week, tab)}
      tabs={[
        { value: 'jobs', label: 'Jobs', content: jobs },
        {
          value: 'workload',
          label: 'Workload',
          content: view.tab === 'workload' && (
            <PlantWorkload cursor={cursor} week={view.week} onChange={change} />
          ),
        },
      ]}
    />
  );
}

function useJobAccess() {
  return useQuery(PlantJobAccess, {
    fetchPolicy: 'no-cache',
    context: { queryDeduplication: false },
  });
}

function JobList({ access }: { access: ReturnType<typeof useJobAccess> }) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const permissions: readonly string[] = access.data?.coreViewer.plantPermissions ?? [];
  const cursor = access.data?.planningBoardChanges.cursor;
  const { plant } = useShell();
  const client = useApolloClient();
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const view = useMemo(() => plantJobsSearch(search), [search]);
  const { page = 1, after, before } = view;
  const show = useCallback(
    (changes: Record<string, unknown>, replace = true) =>
      void navigate({
        to: '.',
        search: {
          ...plantJobsSearch({
            ...view,
            page: undefined,
            after: undefined,
            before: undefined,
            ...changes,
          }),
          ...(search.view === 'table' && { view: 'table' }),
        },
        replace,
      }),
    [view, navigate, search.view],
  );
  const canReadMachines = ['core.equipment:read', 'core.equipmentGroup:read'].every((key) =>
    permissions.includes(key),
  );
  const calendar = permissions.includes('core.calendar:read');
  const draft = permissions.includes('planning.jobOrder:lock');
  const [machines, setMachines] = useState<Machines>();
  const [machineError, setMachineError] = useState(false);
  const [reloadMachines, setReloadMachines] = useState(0);
  useEffect(() => {
    if (!canReadMachines) return;
    let active = true;
    void machinesAt(client).then(
      (value) => {
        if (active) {
          setMachines(value);
          setMachineError(false);
        }
      },
      () => {
        if (active) setMachineError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [canReadMachines, client, reloadMachines]);
  const { id, desc } = sortOf<keyof typeof sortFields>(view, 'start');
  const { data, previousData, error, refetch, loading } = useQuery(PlantJobPage, {
    skip: cursor === undefined,
    fetchPolicy: 'no-cache',
    context: { queryDeduplication: false },
    variables: {
      search: view.q ?? null,
      late: view.late ? true : null,
      status: view.status ?? null,
      machine: view.equipment ?? null,
      articleId: view.article ?? null,
      after: after ?? null,
      before: before ?? null,
      article: permissions.includes('core.article:read'),
      calendar,
      draft,
      sort: [
        {
          field: sortFields[id],
          direction: desc ? 'DESC' : 'ASC',
        },
      ],
    },
  });
  const result = data ?? previousData;
  const jobs = result?.planningJobOrders;
  const rows = useMemo(() => jobs?.edges.map((e) => e.node) ?? [], [jobs]);
  const [refresh] = useState(frameRefresh);
  const loaded = useMemo(() => new Set(rows.map((j) => j.id)), [rows]);
  const expires = useMemo(
    () =>
      new Map(
        rows.flatMap((job) =>
          job.softLock ? [[job.id, Date.parse(job.softLock.expiresAt)] as const] : [],
        ),
      ),
    [rows],
  );
  const connected = useBoardRefresh(
    cursor ?? '',
    cursor === undefined ? undefined : loaded,
    () => {
      void refresh(() => refetch()).catch(() => {
        /* PageFrame displays the query error. */
      });
    },
    expires,
    () => true,
  );
  const lastResult = useRef<string | undefined>(undefined);
  const wasConnected = useRef(connected);
  useEffect(() => {
    const messages: string[] = [];
    if (wasConnected.current !== connected) {
      messages.push(connected ? 'Live updates resumed.' : 'Live updates paused. Reconnecting…');
      wasConnected.current = connected;
    }
    if (jobs && !loading && !error) {
      const key = JSON.stringify([view, jobs.totalCount]);
      if (lastResult.current !== undefined && key !== lastResult.current)
        messages.push(
          `${jobs.totalCount} matching ${jobs.totalCount === 1 ? 'job' : 'jobs'}. Page ${page}.`,
        );
      lastResult.current = key;
    }
    if (messages.length) announce(messages.join(' '));
  }, [connected, jobs, loading, error, view, page]);
  const zone = result?.coreCalendars?.find((c) => c.isDefault)?.timeZone;
  const canPlan = zone && canReadMachines;
  const columns = useMemo(() => {
    const at = (instant: string | null | undefined) =>
      instant ? formatPlantDateTime(Date.parse(instant), zone ?? 'UTC') : '—';
    const machineName = (key: string | null) => {
      if (!key) return 'Not placed';
      const m = machines?.get(key);
      return m ? `${m.name} (${m.code})${m.archivedAt ? ' (archived)' : ''}` : 'Assigned';
    };
    const cols: DataTableColumn<Job>[] = [
      {
        id: 'job',
        header: 'Job',
        sortable: true,
        cell: (job) => (
          <Link
            className="underline"
            to={
              planningLinks.orders.order(
                { plant, orderId: job.productionOrderId },
                { source: 'plant' },
              ).href
            }
          >
            {job.displayNumber}
          </Link>
        ),
      },
      { id: 'name', header: 'Operation', sortable: true, cell: (job) => job.name },
      { id: 'sequence', header: 'Sequence', sortable: true, cell: (job) => job.sequence },
      {
        id: 'article',
        header: 'Article',
        cell: (job) => {
          const article = job.productionOrder?.article;
          return article ? (
            <Button
              variant="link"
              aria-label={`Filter by article ${article.code}`}
              onClick={() => show({ article: article.id })}
            >
              {article.code}
            </Button>
          ) : (
            'Unavailable'
          );
        },
      },
      {
        id: 'quantity',
        header: 'Quantity',
        numeric: true,
        cell: (job) =>
          formatQuantity(job.quantity) +
          (job.productionOrder?.stockUnit
            ? ` ${unitOf(job.productionOrder.stockUnit).symbol}`
            : ''),
      },
      {
        id: 'status',
        header: 'Status',
        cell: (job) => (
          <>
            {label(job.status)}
            {job.operation?.isLocked && ', Hard lock'}
            {job.draftStatus && (
              <strong className="block">
                My draft
                {job.draftSplitQuantity && `: split ${job.draftSplitQuantity} into a new job`}
                {job.draftStatus === 'OK' ? '' : ` (${job.draftStatus})`}
              </strong>
            )}
          </>
        ),
      },
      { id: 'machine', header: 'Machine', cell: (job) => machineName(job.equipmentId) },
      { id: 'start', header: 'Start', sortable: true, cell: (job) => at(job.setupStartAt) },
      { id: 'end', header: 'End', cell: (job) => at(job.endAt) },
      {
        id: 'deadline',
        header: 'Deadline',
        sortable: true,
        cell: ({ productionOrder: order }) =>
          order?.lateFacts?.deadlineAt
            ? at(order.lateFacts.deadlineAt)
            : order?.deadlineDate
              ? `${order.deadlineDate} ${order.deadlineTime ?? '(unresolved)'}`
              : 'No deadline',
      },
      {
        id: 'plannedEnd',
        header: 'Order end',
        sortable: true,
        cell: (job) => at(job.productionOrder?.lateFacts?.plannedEndAt),
      },
      {
        id: 'lateBy',
        header: 'Saved plan',
        sortable: true,
        cell: (job) => {
          const delay = job.productionOrder?.lateFacts?.delayS;
          const text = savedPlanLabel(delay);
          const open = expanded.has(job.id);
          if (!job.productionOrder || (!open && (delay == null || delay <= 0))) return text;
          return (
            <span className="inline-flex items-center gap-1">
              <Button
                variant="ghost"
                aria-label={`Late facts for ${job.displayNumber}`}
                className="group/late"
                aria-expanded={open}
                aria-controls={open ? `late-${job.id}` : undefined}
                onClick={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (next.has(job.id)) next.delete(job.id);
                    else next.add(job.id);
                    return next;
                  })
                }
              >
                <ChevronRight aria-hidden className="size-4 group-aria-expanded/late:rotate-90" />
                Late facts
              </Button>
              {text}
            </span>
          );
        },
      },
      {
        id: 'lock',
        header: 'Reservation',
        cell: (job) => (job.softLock ? (job.softLock.mine ? 'Mine' : 'Another planner') : '—'),
      },
    ];
    if (canPlan && draft && permissions.includes('core.routing:read'))
      cols.push({
        id: 'move',
        header: 'Schedule',
        cell: (job) => {
          if (
            !connected ||
            loading ||
            !job.operation ||
            job.operation.isLocked ||
            job.draftSplitQuantity ||
            job.status !== 'planned' ||
            (job.softLock && !job.softLock.mine) ||
            (job.draftStatus && job.draftStatus !== 'OK')
          )
            return '—';
          const start = job.setupStartAt;
          return (
            <Link
              className="underline"
              aria-label={`Move ${job.displayNumber}`}
              to={
                planningLinks.board(
                  { plant },
                  {
                    source: 'plant',
                    move: job.id,
                    ...(start && { from: plantDateOf(Date.parse(start), zone) }),
                  },
                ).href
              }
            >
              Move
            </Link>
          );
        },
      });
    return cols;
  }, [zone, machines, plant, canPlan, draft, permissions, connected, loading, show, expanded]);
  const reset = () =>
    void navigate({
      to: '.',
      search: { source: 'plant', ...(search.view === 'table' && { view: 'table' }) },
      replace: true,
    });
  let state: PageState = { status: 'ready' };
  if (access.error)
    state = {
      status: 'error',
      title: 'Could not load job orders',
      error: access.error,
      onRetry: () => access.refetch(),
    };
  else if (hasErrorCode(error, 'planning.job_order_limit'))
    state = {
      status: 'error',
      title: 'Too many orders to compare',
      description:
        'Narrow the search to 5,000 production orders or fewer, add a filter or reset the job list.',
      error,
      onRetry: () => refetch(),
      action: (
        <Button variant="link" onClick={reset}>
          Reset job list
        </Button>
      ),
    };
  else if (error)
    state = {
      status: 'error',
      title: 'Could not load job orders',
      error,
      onRetry: () => refetch(),
    };
  else if (!jobs) state = { status: 'loading' };
  else if (!rows.length)
    state = {
      status: 'empty',
      description:
        page > 1
          ? 'The list has changed. Return to the first page.'
          : view.q || view.late || view.status || view.equipment || view.article
            ? 'Clear a filter or change the search.'
            : 'Release a production order to create jobs, or choose another status.',
      title:
        page > 1
          ? 'No jobs on this page'
          : view.q || view.late || view.status || view.equipment || view.article
            ? 'No job orders match these filters'
            : 'No open job orders',
      action: (
        <Button variant="link" onClick={reset}>
          Reset job list
        </Button>
      ),
    };
  const info = jobs?.pageInfo;
  return (
    <PageFrame
      title="Job orders"
      state={state}
      actions={
        access.data && (
          <>
            <Link
              className={buttonVariants({ variant: 'outline' })}
              to={planningLinks.release({ plant }).href}
            >
              Release orders
            </Link>
            {canPlan && (
              <Link
                className={buttonVariants({ variant: 'outline' })}
                to={planningLinks.board({ plant }, { source: 'plant' }).href}
              >
                Plant planning board
              </Link>
            )}
          </>
        )
      }
      toolbar={
        access.data && (
          <div className="grid gap-2">
            <div className="flex flex-wrap items-end gap-3">
              <OrderListToolbar
                searchId="plant-job-search"
                searchLabel="Search job orders"
                q={view.q ?? ''}
                onSearch={(q) => show({ q })}
                lateOnly={!!view.late}
                onLateOnlyChange={(on) => show({ late: on ? 1 : undefined })}
                fields={[]}
                onFilterChange={() => {}}
                onClearFilters={reset}
              />
              <SelectField
                label="Status"
                value={view.status ?? ''}
                options={[
                  { value: '', label: 'Open jobs' },
                  ...statuses.map((value) => ({ value, label: label(value) })),
                ]}
                onChange={(e) => show({ status: e.target.value })}
              />
              {machines && (
                <SelectField
                  label="Machine"
                  value={view.equipment ?? ''}
                  options={[
                    { value: '', label: 'All machines' },
                    { value: 'none', label: 'Not placed' },
                    ...[...machines.values()].map((m) => ({
                      value: m.id,
                      label: `${m.name} (${m.code})`,
                    })),
                  ]}
                  onChange={(e) => show({ equipment: e.target.value })}
                />
              )}
              {view.article && (
                <Button variant="outline" onClick={() => show({ article: undefined })}>
                  Remove article filter
                </Button>
              )}
              <Button variant="outline" onClick={reset}>
                Reset
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {jobs ? `${jobs.totalCount} matching jobs. ` : ''}Times in {zone ?? 'UTC'}.
              {draft &&
                ' Machine, Start and End include your draft. Order end and lateness use the saved plan.'}
              {!connected ? ' Live updates paused. Reconnecting…' : ''}
            </p>
            {machineError && (
              <Button variant="link" onClick={() => setReloadMachines((n) => n + 1)}>
                Retry machine names
              </Button>
            )}
          </div>
        )
      }
    >
      <DataTable
        label="Job orders"
        rows={rows}
        columns={columns}
        getRowId={(job) => job.id}
        rowDetails={(job) =>
          expanded.has(job.id) && job.productionOrder ? (
            <SavedLateFacts
              key={job.productionOrderId}
              orderNumber={job.productionOrder.number}
              zone={zone ?? 'UTC'}
              job={job.displayNumber}
              jobId={job.id}
              orderId={job.productionOrderId}
              id={`late-${job.id}`}
            />
          ) : null
        }
        loading={!jobs}
        stale={loading && !!jobs}
        sort={{ id, desc }}
        onSortChange={(s) => show({ sort: `${s.desc ? '-' : ''}${s.id}` })}
        paging={{
          page,
          pageSize: 25,
          totalCount: jobs?.totalCount ?? 0,
          hasPreviousPage: page > 1 && !loading,
          hasNextPage: !!info?.hasNextPage && !!info.endCursor && !loading,
          onPrevious: () =>
            show(
              page > 2 && info?.startCursor && info.hasPreviousPage
                ? { page: page - 1, before: info.startCursor }
                : {},
              false,
            ),
          onNext: () => show({ page: page + 1, after: info?.endCursor }, false),
        }}
      />
    </PageFrame>
  );
}
