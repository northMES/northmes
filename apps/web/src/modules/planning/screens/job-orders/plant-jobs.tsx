// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useApolloClient, useQuery } from '@apollo/client/react';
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
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChoiceMenu } from '../../../../ui/components/choice-menu/index.ts';
import {
  DataTable,
  type DataTableColumn,
  type DataTableGroup,
} from '../../../../ui/components/data-table/index.ts';
import { DetailTabs } from '../../../../ui/components/detail-tabs/index.ts';
import { PageFrame, type PageState } from '../../../../ui/components/page-frame/index.ts';
import { StatusBadge } from '../../../../ui/components/status-badge/index.ts';
import { announce } from '../../../../ui/lib/announce.ts';
import { isBrowserZone } from '../../../../ui/lib/browser-zone.ts';
import { useDataLanguage } from '../../../../ui/lib/data-language.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Button, buttonVariants } from '../../../../ui/primitives/button.tsx';
import { frameRefresh } from '../../board-refresh.ts';
import {
  type ListFilterField,
  OrderListToolbar,
} from '../../components/order-list-toolbar/index.ts';
import { plantJobFilterLimit, plantJobStatuses, plantJobsSearch } from '../../job-orders-search.ts';
import { sortOf, urlSearchOf } from '../../order-list-search.ts';
import { machinesAt } from '../../plant-timeline.ts';
import { savedPlanLabel } from '../../saved-plan-label.ts';
import { plantDateOf } from '../../timeline/time-scale.ts';
import { useBoardRefresh } from '../../use-board-refresh.ts';
import { usePlanningSearch } from '../../use-planning-search.ts';
import { SavedLateFacts } from './job-orders-late-facts.tsx';
import { jobOrderCountText } from './job-orders-rows.ts';
import { PlantJobAccess } from './plant-job-access.graphql.ts';
import { PlantJobPage, type PlantJobPageQuery } from './plant-jobs.graphql.ts';
import { PlantWorkload } from './plant-workload.tsx';

type Job = PlantJobPageQuery['planningJobOrders']['edges'][number]['node'];
type Machines = Awaited<ReturnType<typeof machinesAt>>;
const groupSort = {
  equipment: { field: 'EQUIPMENT', direction: 'ASC' },
  startDay: { field: 'START_DAY', direction: 'ASC' },
} as const;
const sortFields = {
  start: 'START',
  end: 'END',
  machine: 'EQUIPMENT',
  job: 'NUMBER',
  sequence: 'SEQUENCE',
  name: 'NAME',
  deadline: 'DEADLINE',
  plannedEnd: 'PLANNED_END',
  lateBy: 'DELAY',
} as const;
const label = (status: string) => status.charAt(0).toUpperCase() + status.slice(1);

function machineName(machines: Machines | undefined, key: string | null) {
  if (!key) return 'Not placed';
  const m = machines?.get(key);
  return m ? `${m.name} (${m.code})${m.archivedAt ? ' (archived)' : ''}` : 'Assigned';
}

function filterFields(
  view: ReturnType<typeof plantJobsSearch>,
  result: PlantJobPageQuery | undefined,
  machines: Machines | undefined,
  equipment: boolean,
  article: boolean,
  overLimit: boolean,
) {
  const fields: ListFilterField[] = [];
  if (equipment) {
    const counts = new Map(result?.machineCounts?.map((c) => [c.value, c.count]));
    const countsUnavailable = overLimit || result?.machineCounts === null;
    const options = countsUnavailable && machines ? machines.keys() : counts.keys();
    const choices = new Set([...options, ...(view.equipment ?? [])]);
    choices.delete('none');
    const values = [...choices]
      .map((value) => {
        const m = machines?.get(value);
        return {
          value,
          label: m ? `${m.name} (${m.code})${m.archivedAt ? ' (archived)' : ''}` : value,
          count: counts.get(value) ?? 0,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
    values.push({ value: 'none', label: 'Not placed', count: counts.get('none') ?? 0 });
    fields.push({
      key: 'equipment',
      maxSelected: plantJobFilterLimit,
      countsUnavailable,
      label: 'Machine',
      heading: 'Show job orders on these machines',
      remove: 'Remove the machine filter',
      values,
      picked: view.equipment ?? [],
    });
  }
  fields.push({
    key: 'status',
    countsUnavailable: overLimit || result?.statusCounts === null,
    label: 'Status',
    heading: 'Show job orders with these statuses',
    remove: 'Remove the status filter',
    picked: view.status ?? [],
    values: plantJobStatuses.map((value) => ({
      value,
      label: label(value),
      count: result?.statusCounts?.find((c) => c.value === value)?.count ?? 0,
    })),
  });
  if (article) {
    const counts = new Map(result?.articleCounts?.map((c) => [c.value, c]));
    const visible = new Map(
      result?.planningJobOrders.edges.map(({ node }) => [
        node.productionOrder?.article?.id,
        node.productionOrder?.article?.code,
      ]),
    );
    const values = [...new Set([...counts.keys(), ...(view.article ?? [])])]
      .map((value) => ({
        value,
        label: counts.get(value)?.code ?? visible.get(value) ?? value,
        count: counts.get(value)?.count ?? 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
    fields.push({
      key: 'article',
      maxSelected: plantJobFilterLimit,
      countsUnavailable: overLimit || result?.articleCounts === null,
      label: 'Article',
      heading: 'Show job orders of these articles',
      remove: 'Remove the article filter',
      values,
      picked: view.article ?? [],
    });
  }
  return fields;
}

// Two full ID arrays exceed the 100,000-byte POST limit. Above 2,000 combined
// choices, pack each large list so even 2,000 packed plus 1,000 plain IDs fit.
function selectionVariables({ equipment, article }: ReturnType<typeof plantJobsSearch>) {
  const compact = (equipment?.length ?? 0) + (article?.length ?? 0) > 2000;
  function pack(ids?: string[]) {
    if (!compact || !ids || ids.length <= 1000) return null;
    let bytes = '';
    for (const id of ids) {
      if (id === 'none') continue;
      const hex = id.replaceAll('-', '');
      for (let i = 0; i < hex.length; i += 2) {
        bytes += String.fromCharCode(Number.parseInt(hex.slice(i, i + 2), 16));
      }
    }
    return (ids.includes('none') ? 'none:' : '') + btoa(bytes);
  }
  const equipmentPacked = pack(equipment);
  const articlePacked = pack(article);
  return {
    equipmentIds: equipmentPacked ? null : (equipment ?? null),
    articleIds: articlePacked ? null : (article ?? null),
    equipmentPacked,
    articlePacked,
  };
}

// A fragment stays in the browser on reload. Only validated UUID lists and
// the "none" machine choice go here, so neither list can contain a semicolon.
const filterPrefix = 'job-filters=';
function jobLocation(view: ReturnType<typeof plantJobsSearch>, table: boolean) {
  const { equipment, article, ...rest } = view;
  const large = (equipment?.length ?? 0) + (article?.length ?? 0) > 100;
  return {
    search: { ...urlSearchOf(large ? rest : view), ...(table && { view: 'table' }) },
    hash: large ? `${filterPrefix}${equipment?.join(',') ?? ''};${article?.join(',') ?? ''}` : '',
  };
}

function useJobSearch() {
  const query = usePlanningSearch();
  const hash = useRouterState({ select: (state) => state.location.hash });
  const search = useMemo(() => {
    if (!hash.startsWith(filterPrefix) || query.equipment != null || query.article != null)
      return query;
    const [equipment, article] = hash.slice(filterPrefix.length).split(';');
    return { ...query, equipment: equipment || undefined, article: article || undefined };
  }, [query, hash]);
  return { query, search };
}

/** Capture the event cursor before reading a page, including jobs outside the board's dates. */
export function PlantJobs() {
  const navigate = useNavigate();
  const location = useJobSearch();
  const view = useMemo(() => plantJobsSearch(location.search), [location.search]);
  const access = useJobAccess();
  const permissions: readonly string[] = access.data?.coreViewer.plantPermissions ?? [];
  const cursor = access.data?.planningBoardChanges.cursor;
  const jobs = <JobList access={access} location={location} />;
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
      ...jobLocation(plantJobsSearch({ ...view, tab, week }), location.search.view === 'table'),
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

function JobQuantity({ job }: { job: Job }) {
  const formats = usePresentation();
  const unit = job.productionOrder?.stockUnit;
  return unit ? formatQuantity(job.quantity, unit, formats) : formatNumber(job.quantity, formats);
}

function SplitDescription({ quantity }: { quantity: string }) {
  const formats = usePresentation();
  return `: split ${formatNumber(quantity, formats)} into a new job`;
}

function JobList({
  access,
  location: { query, search },
}: {
  access: ReturnType<typeof useJobAccess>;
  location: ReturnType<typeof useJobSearch>;
}) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const permissions: readonly string[] = access.data?.coreViewer.plantPermissions ?? [];
  const cursor = access.data?.planningBoardChanges.cursor;
  const { plant } = useShell();
  const client = useApolloClient();
  const navigate = useNavigate();
  const equipment = permissions.includes('core.equipment:read');
  const calendar = permissions.includes('core.calendar:read');
  const article = permissions.includes('core.article:read');
  const removedGroup =
    (!equipment && search.group === 'equipment') || (!calendar && search.group === 'startDay');
  const unavailableSort = !equipment && (search.sort === 'machine' || search.sort === '-machine');
  const removedFilter =
    unavailableSort ||
    removedGroup ||
    (!equipment && search.equipment != null) ||
    (!article && search.article != null);
  const view = useMemo(
    () =>
      plantJobsSearch({
        ...search,
        ...(removedGroup && { group: undefined }),
        ...(unavailableSort && { sort: undefined }),
        ...(removedFilter && { page: undefined, after: undefined, before: undefined }),
        ...(!equipment && { equipment: undefined }),
        ...(!article && { article: undefined }),
      }),
    [search, equipment, article, removedGroup, unavailableSort, removedFilter],
  );
  const { page = 1, after, before } = view;
  const selections = useMemo(() => selectionVariables(view), [view]);
  const show = useCallback(
    (changes: Record<string, unknown>, replace = true) =>
      void navigate({
        to: '.',
        ...jobLocation(
          plantJobsSearch({
            ...view,
            page: undefined,
            after: undefined,
            before: undefined,
            ...changes,
          }),
          search.view === 'table',
        ),
        replace,
      }),
    [view, navigate, search.view],
  );
  useEffect(() => {
    // Wait for access before replacing a shared link. The first page request
    // already uses the permitted filters and no cursor.
    if (cursor === undefined) return;
    if (removedFilter) show({});
    else if ((query.equipment != null || query.article != null) && jobLocation(view, false).hash)
      show({ page, after, before });
  }, [cursor, removedFilter, show, query, view, page, after, before]);
  const draft = permissions.includes('planning.jobOrder:lock');
  const [machines, setMachines] = useState<Machines>();
  const [machineError, setMachineError] = useState(false);
  const [reloadMachines, setReloadMachines] = useState(0);
  useEffect(() => {
    if (!equipment) return;
    let active = true;
    void machinesAt(client, false).then(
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
  }, [equipment, client, reloadMachines]);
  const { id, desc } = sortOf<keyof typeof sortFields>(view, 'start');
  const { data, previousData, error, refetch, loading } = useQuery(PlantJobPage, {
    skip: cursor === undefined,
    fetchPolicy: 'no-cache',
    context: { queryDeduplication: false },
    variables: {
      search: view.q ?? null,
      late: view.late ? true : null,
      statuses: view.status ?? null,
      ...selections,
      after: after ?? null,
      before: before ?? null,
      article,
      equipment,
      calendar,
      draft,
      sort: [
        ...(view.group && groupSort[view.group].field !== sortFields[id]
          ? [groupSort[view.group]]
          : []),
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
  const overLimit = hasErrorCode(error, 'planning.job_order_limit');
  const fields = filterFields(view, result, machines, equipment, article, overLimit);
  const unavailable = fields
    .filter((field) => field.countsUnavailable)
    .map((field) => `${field.label} counts unavailable.`)
    .join(' ');
  const lastUnavailable = useRef('');
  const lastResult = useRef<string | undefined>(undefined);
  const wasConnected = useRef(connected);
  const presentation = usePresentation();
  const matching = jobs
    ? `${formatNumber(String(jobs.totalCount), presentation)} matching ${jobs.totalCount === 1 ? 'job' : 'jobs'}`
    : undefined;
  useEffect(() => {
    const messages: string[] = [];
    if (wasConnected.current !== connected) {
      messages.push(connected ? 'Live updates resumed.' : 'Live updates paused. Reconnecting…');
      wasConnected.current = connected;
    }
    if (jobs && !loading && !error) {
      const key = JSON.stringify([view, jobs.totalCount]);
      if (lastResult.current !== undefined && key !== lastResult.current)
        messages.push(`${matching}. Page ${page}.`);
      lastResult.current = key;
    }
    if (!loading && (overLimit || (jobs && !error)) && unavailable !== lastUnavailable.current) {
      messages.push(unavailable || 'Filter counts available again.');
      lastUnavailable.current = unavailable;
    }
    if (messages.length) announce(messages.join(' '));
  }, [connected, jobs, loading, error, overLimit, view, page, unavailable, matching]);
  const defaultCalendar = result?.coreCalendars?.find((c) => c.isDefault);
  const zone = rows[0]?.startDayTimeZone ?? defaultCalendar?.timeZone ?? presentation.timeZone;
  const formats = useMemo(
    () => ({ ...presentation, timeZone: zone ?? 'UTC' }),
    [presentation, zone],
  );
  const groups = useMemo((): DataTableGroup<Job>[] | undefined => {
    const field = view.group;
    if (!field || !data) return;
    const buckets = Map.groupBy(rows, (job) =>
      !job.equipmentId || !job.setupStartAt
        ? 'none'
        : field === 'equipment'
          ? job.equipmentId
          : plantDateOf(Date.parse(job.setupStartAt), zone ?? 'UTC'),
    );
    return Array.from(buckets, ([id, items]) => {
      const key = `${plant}:${field}:${id}`;
      const first = items[0];
      return {
        id: key,
        label:
          id === 'none' || !first?.setupStartAt
            ? 'Not placed'
            : field === 'equipment'
              ? machineName(machines, id)
              : formatPlantDate(id, formats),
        rows: items,
        count: jobOrderCountText(first?.groupCount ?? items.length),
        expanded: !closed.has(key),
        onExpandedChange: (open: boolean) =>
          setClosed((current) => {
            const next = new Set(current);
            if (open) next.delete(key);
            else next.add(key);
            return next;
          }),
      };
    });
  }, [view.group, data, rows, zone, formats, plant, machines, closed]);
  const canPlan =
    defaultCalendar && zone && equipment && permissions.includes('core.equipmentGroup:read');
  const language = useDataLanguage();
  const columns = useMemo(() => {
    const local = isBrowserZone(formats.timeZone);
    const at = (instant: string | null | undefined) =>
      instant ? (
        <time dateTime={instant} className="block min-w-32 tabular-nums">
          {formatPlantDateTime(instant, formats, { zoneName: local ? 'auto' : 'always' })}
        </time>
      ) : (
        '—'
      );
    const cols: DataTableColumn<Job>[] = [
      {
        id: 'job',
        header: 'Job',
        sortable: true,
        cell: (job) => (
          <Link
            className="inline-block min-h-(--nm-target-min) w-32 wrap-anywhere font-mono text-xs font-semibold leading-6 text-link underline underline-offset-2"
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
      {
        id: 'article',
        header: 'Article',
        cell: (job) => {
          const article = job.productionOrder?.article;
          return article ? (
            <span className="flex w-56 flex-wrap items-baseline gap-x-2 wrap-anywhere">
              <strong lang={language} className="font-semibold">
                {article.name}
              </strong>
              <Button
                variant="link"
                className="h-auto min-h-(--nm-target-min) min-w-(--nm-target-min) max-w-full rounded-sm px-0 text-start font-mono text-xs whitespace-normal text-link underline underline-offset-2"
                aria-label={`Filter by article ${article.code}`}
                onClick={() => show({ article: article.id })}
              >
                {article.code}
              </Button>
            </span>
          ) : (
            'Unavailable'
          );
        },
      },
      {
        id: 'name',
        header: 'Operation',
        sortable: true,
        cell: (job) => <span className="block min-w-24 wrap-anywhere">{job.name}</span>,
      },
      {
        id: 'sequence',
        header: 'Sequence',
        sortable: true,
        numeric: true,
        cell: (job) => job.sequence,
      },
      {
        id: 'quantity',
        header: 'Quantity',
        numeric: true,
        cell: (job) => (
          <span className="font-semibold whitespace-nowrap">
            <JobQuantity job={job} />
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        cell: (job) => (
          <span className="flex flex-wrap items-center gap-1">
            <StatusBadge tone="neutral">{label(job.status)}</StatusBadge>
            {job.operation?.isLocked && <StatusBadge tone="neutral">Hard lock</StatusBadge>}
            {job.draftStatus && (
              <strong className="block">
                My draft
                {job.draftSplitQuantity && <SplitDescription quantity={job.draftSplitQuantity} />}
                {job.draftStatus === 'OK' ? '' : ` (${job.draftStatus})`}
              </strong>
            )}
          </span>
        ),
      },
      {
        id: 'machine',
        header: 'Machine',
        sortable: equipment,
        cell: (job) =>
          job.equipmentId ? (
            <span className="block min-w-28 wrap-anywhere">
              {machineName(machines, job.equipmentId)}
            </span>
          ) : (
            <StatusBadge tone="warning">Not placed</StatusBadge>
          ),
      },
      { id: 'start', header: 'Start', sortable: true, cell: (job) => at(job.setupStartAt) },
      { id: 'end', header: 'End', sortable: true, cell: (job) => at(job.endAt) },
      {
        id: 'deadline',
        header: 'Deadline',
        sortable: true,
        cell: ({ productionOrder: order }) =>
          order?.lateFacts?.deadlineAt
            ? at(order.lateFacts.deadlineAt)
            : order?.deadlineDate
              ? `${formatPlantDate(order.deadlineDate, formats)} ${order.deadlineTime ? formatPlantTime(order.deadlineTime, formats) : '(unresolved)'}`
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
                className="group/late h-auto min-h-(--nm-target-min) gap-1 px-1 text-link"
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
              <span
                className={
                  delay != null && delay > 0 ? 'font-semibold text-destructive' : undefined
                }
              >
                {text}
              </span>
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
              className="inline-block min-h-(--nm-target-min) text-link underline underline-offset-2"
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
  }, [
    language,
    zone,
    formats,
    machines,
    equipment,
    plant,
    canPlan,
    draft,
    permissions,
    connected,
    loading,
    show,
    expanded,
  ]);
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
  else if (overLimit)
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
                fields={fields}
                onFilterChange={(key, values) => show({ [key]: values })}
                onClearFilters={() =>
                  show({ equipment: undefined, status: undefined, article: undefined })
                }
              />
              <Button variant="outline" onClick={reset}>
                Reset
              </Button>
            </div>
            {unavailable.length > 0 && (
              <p className="text-sm">
                {unavailable} Narrow the search or another filter to compare at most 5,000 orders.
              </p>
            )}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {jobs && (
                <strong className="text-sm font-semibold text-foreground tabular-nums">
                  {matching}
                </strong>
              )}
              <span>
                Times in {zone ?? 'UTC'}.
                {draft &&
                  ' Machine, Start and End include your draft. Order end and lateness use the saved plan.'}
              </span>
              {!connected && <strong>Live updates paused. Reconnecting…</strong>}
            </div>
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
        scrollLabel="Job orders, scrolls sideways"
        groups={groups}
        headerMenu={
          equipment || calendar ? (
            <ChoiceMenu
              compact
              label="Group by"
              choices={[
                { value: undefined, label: 'No grouping' },
                ...(equipment ? [{ value: 'equipment', label: 'Machine' }] : []),
                ...(calendar ? [{ value: 'startDay', label: 'Start day' }] : []),
              ]}
              value={view.group}
              onChange={(group) => show({ group })}
            />
          ) : undefined
        }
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
        loading={!jobs || (!!view.group && !data)}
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
