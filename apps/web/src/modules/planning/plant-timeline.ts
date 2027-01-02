// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type ApolloClient, CombinedGraphQLErrors } from '@apollo/client';
import { calendarWeeks } from '@northmes/core-contracts';
import {
  type CalendarDeviation,
  type CalendarVersion,
  deadlineMs,
  resolveLocalDateTime,
  runSecondsFor,
  setupSeconds,
  shiftsOn,
} from '@northmes/planning-domain';
import type { BoardRange } from './board-refresh.ts';
import { analyzeGantt, placementWithSegments, timelineQuantity } from './gantt-analysis.ts';
import {
  type GanttDataSource,
  type GanttFrame,
  type GanttJobOrder,
  type GanttOperation,
  type GanttOrder,
  ganttMaxOrders,
  ganttPageSize,
} from './gantt-data.ts';
import { isPlanningRefusal, PlanningRefusal } from './planning-preview.ts';
import { openWindows, workingCalendarOf } from './timeline/availability-shading.ts';
import { TimelineAssignments } from './timeline-assignments.graphql.ts';
import { TimelineBoardRows } from './timeline-board-rows.graphql.ts';
import { TimelineChunk } from './timeline-chunk.graphql.ts';
import { TimelineDeviations } from './timeline-deviations.graphql.ts';
import type { TimelineFrameQuery } from './timeline-frame.graphql.ts';
import { TimelineJobs, type TimelineJobsQuery } from './timeline-jobs.graphql.ts';
import { TimelineMachines, type TimelineMachinesQuery } from './timeline-machines.graphql.ts';
import { TimelineRows, type TimelineRowsQuery } from './timeline-rows.graphql.ts';
import { TimelineUnplaced } from './timeline-unplaced.graphql.ts';

type Row = TimelineRowsQuery['planningGanttRows']['edges'][number]['node'];
type TimelineOrder = Omit<Row['order'], 'parentOrder'> & {
  readonly parentOrder?: Row['order']['parentOrder'];
};
type Assignment = NonNullable<TimelineJobsQuery['planningGanttAssignments']>[number];
type Job = Omit<TimelineJobsQuery['planningGanttJobs'][number], '__typename'> & {
  tools?: NonNullable<TimelineJobsQuery['planningGanttTools']>;
  assignments?: readonly Assignment[];
};
type Machine = TimelineMachinesQuery['coreEquipmentList']['edges'][number]['node'];
type Calendar = TimelineFrameQuery['coreCalendars'][number];

function versionsOf(calendar: Calendar): CalendarVersion[] {
  return calendar.versions.map(({ cycleAnchor, effectiveFrom, weeksJson, weekRule }) => {
    const weeks = calendarWeeks.parse(JSON.parse(weeksJson));
    if (weekRule === 'anchored') return { cycleAnchor, effectiveFrom, weeks };
    if (weekRule === 'isoParity' && weeks.length === 2 && weeks[0] && weeks[1])
      return { cycleAnchor, effectiveFrom, weekRule, weeks: [weeks[0], weeks[1]] };
    throw new Error('Invalid calendar rotation.');
  });
}

export async function machinesAt(client: ApolloClient, groups = true) {
  const machines = new Map<string, Machine>();
  const seen = new Set<string>();
  let after: string | undefined;
  do {
    const { data } = await client.query({
      query: TimelineMachines,
      context: { queryDeduplication: false },
      variables: { after, groups },
      fetchPolicy: 'no-cache',
    });
    if (!data) throw new Error('Missing machines.');
    const { edges, pageInfo } = data.coreEquipmentList;
    for (const { node } of edges) machines.set(node.id, node);
    if (!pageInfo.hasNextPage) break;
    if (!pageInfo.endCursor || seen.has(pageInfo.endCursor))
      throw new Error('Missing machine cursor.');
    seen.add(pageInfo.endCursor);
    after = pageInfo.endCursor;
  } while (after);
  return machines;
}

function frameOf(
  slug: string,
  data: TimelineFrameQuery,
  machines: Map<string, Machine>,
): GanttFrame {
  const base = data.coreCalendars.find((c) => c.isDefault);
  if (!base) throw new Error('Confirm plant working hours.');
  const { timeZone, productionDayStart } = base;
  const deviations: CalendarDeviation[] = [];
  for (const {
    kind,
    startsLocal,
    endsLocal,
    equipmentIds,
    reason,
  } of data.coreCalendarDeviations) {
    if (kind !== 'nonWorking' && kind !== 'overtime')
      throw new Error('Invalid calendar deviation.');
    const equipment = equipmentIds.flatMap((id) => {
      const machine = machines.get(id);
      return machine ? [machine.code] : [];
    });
    // The domain treats an empty list as plant-wide. Never broaden a machine exception.
    if (equipmentIds.length && !equipment.length) continue;
    deviations.push({ kind, startsLocal, endsLocal, equipment, ...(reason && { reason }) });
  }
  const calendars = new Map(
    data.coreCalendars.map((c) => [c.id, { name: c.name, versions: versionsOf(c) }]),
  );
  const machineVersions = new Map<string, CalendarVersion[]>();
  const groups = new Map<string, NonNullable<Machine['group']>>();
  const equipment = Array.from(machines.values(), (machine): GanttFrame['equipment'][number] => {
    const calendar = calendars.get(machine.calendarId ?? base.id);
    if (!calendar || !machine.group) throw new Error('Missing machine calendar or group.');
    if (machine.calendarId && machine.calendarId !== base.id)
      machineVersions.set(machine.code, calendar.versions);
    groups.set(machine.group.id, machine.group);
    const unavailableReason = machine.archivedAt
      ? 'archived'
      : !machine.isPlannable
        ? 'not plannable'
        : undefined;
    return {
      id: machine.id,
      code: machine.code,
      name: unavailableReason ? `${machine.name} (${unavailableReason})` : machine.name,
      group: machine.group.code,
      isPlannable: !unavailableReason,
      ...(unavailableReason && { unavailableReason }),
      calendar: calendar.name,
    };
  });
  const { deadlineRule, leadTimeBasis, retoolOverlapsLeadTime, frozenHours } =
    data.planningTimelineSettings;
  if (
    (deadlineRule !== 'startOfDay' && deadlineRule !== 'endOfShift') ||
    (leadTimeBasis !== 'working' && leadTimeBasis !== 'elapsed')
  )
    throw new Error('Unknown timeline rule.');
  const nowMs = Date.now();
  return {
    plant: { slug, timeZone, productionDayStart },
    nowMs,
    fenceMs: nowMs + (frozenHours ?? 0) * 3600000,
    settings: {
      deadlineRule,
      leadTimeBasis,
      retoolOverlapsLeadTime,
      frozenHours: frozenHours ?? 0,
      shiftEndForDeadline: '',
    },
    calendar: { name: base.name, versions: versionsOf(base), machineVersions, deviations },
    equipment,
    equipmentGroups: [...groups.values()],
  };
}

function deadline(order: TimelineOrder, frame: GanttFrame) {
  const { deadlineDate, deadlineTime } = order;
  if (!deadlineDate) return {};
  const { timeZone } = frame.plant;
  if (deadlineTime || frame.settings.deadlineRule === 'startOfDay')
    return {
      deadlineDate,
      ...(deadlineTime != null && { deadlineTime }),
      deadlineMs: deadlineMs({ deadlineDate, deadlineTime }, frame.settings, timeZone),
    };
  const date = Temporal.PlainDate.from(deadlineDate);
  const ends = shiftsOn(workingCalendarOf(frame.calendar, timeZone), date).map((shift) => {
    const end = shift.end <= shift.start ? date.add({ days: 1 }) : date;
    return resolveLocalDateTime(timeZone, `${end.toString()}T${shift.end}`);
  });
  return { deadlineDate, ...(ends.length && { deadlineMs: Math.max(...ends) }) };
}

export function releasedJob(
  job: Job,
  settings: TimelineFrameQuery['planningTimelineSettings'],
  machines: Map<string, Machine>,
) {
  const { operation } = job;
  if (!operation) throw new Error('Missing released operation.');
  const factor =
    settings.planningFactorSource === 'factor'
      ? settings.planningFactor
      : settings.planningFactorSource === 'oeeTarget'
        ? (operation.oeeTargetRatio ?? 1)
        : 1;
  if (!factor) throw new Error('Missing planning factor.');
  const rates = {
    cycleSeconds: job.cycleTime,
    cycleTimeEntry: { value: job.cycleTimeEntryValue, unit: job.cycleTimeEntryUnit },
    piecesPerCycle: Number(operation.piecesPerCycle),
    cyclesPerPiece: Number(operation.cyclesPerPiece),
    planningFactor: factor,
    fixedSeconds: operation.fixedTimeS,
    retoolSeconds: operation.retoolTimeS,
  };
  const timesForTool = (toolId: string | null) => {
    const tool = job.tools?.find((choice) => choice.toolId === toolId);
    const machineTimes = new Map<
      string,
      Pick<GanttJobOrder, 'rates' | 'plannedSetupS' | 'plannedRunS'>
    >();
    for (const assignment of job.assignments ?? []) {
      const machine = machines.get(assignment.equipmentId);
      if (!machine?.isPlannable || machine.archivedAt) continue;
      const { cycleTimeEntryValue: value, cycleTimeEntryUnit: unit } = assignment;
      const effective = {
        ...rates,
        cycleSeconds: assignment.cycleTime ?? rates.cycleSeconds,
        cycleTimeEntry: value != null && unit != null ? { value, unit } : rates.cycleTimeEntry,
        retoolSeconds: assignment.retoolTime ?? rates.retoolSeconds,
        piecesPerCycle:
          tool?.piecesPerCycle ?? assignment.piecesPerCycle ?? operation.piecesPerCycle,
        cyclesPerPiece: assignment.cyclesPerPiece ?? operation.cyclesPerPiece,
      };
      machineTimes.set(machine.code, {
        plannedRunS: runSecondsFor(job.quantity, effective),
        plannedSetupS: effective.retoolSeconds + effective.fixedSeconds,
        rates: {
          ...effective,
          piecesPerCycle: Number(effective.piecesPerCycle),
          cyclesPerPiece: Number(effective.cyclesPerPiece),
        },
      });
    }
    return machineTimes;
  };
  const machineTimes = timesForTool(job.toolId);
  const sendAhead = timelineQuantity(operation.sendAheadQuantity);
  const step: GanttOperation = {
    id: operation.id,
    // A job adds a split suffix to the shared order.operation number.
    displayNumber: job.displayNumber.replace(/^([^.]+\.\d+)\.\d+$/, '$1'),
    sequence: job.sequence,
    name: job.name,
    ...timelineQuantity(operation.quantity),
    rates,
    leadTimeS: operation.leadTimeS,
    sendAheadQuantity: sendAhead.quantity,
    sendAheadQuantityText: sendAhead.quantityText,
    isLocked: operation.isLocked,
    version: operation.version,
    assignmentsUnavailable: job.assignments === undefined,
    allowedEquipment: [...machineTimes.keys()],
  };
  const row = timelineRow(
    job,
    machines,
    operation.id,
    rates,
    job.plannedRunS ??
      runSecondsFor(job.quantity, {
        ...rates,
        piecesPerCycle: operation.piecesPerCycle,
        cyclesPerPiece: operation.cyclesPerPiece,
      }),
    job.plannedSetupS ?? setupSeconds(rates),
  );
  return {
    step,
    row: { ...row, machineTimes, timesForTool, ...(job.tools && { tools: job.tools }) },
  };
}

function timelineRow(
  job: Pick<
    Job,
    | 'id'
    | 'version'
    | 'softLock'
    | 'productionOrderId'
    | 'quantity'
    | 'displayNumber'
    | 'status'
    | 'equipmentId'
    | 'toolId'
    | 'frozenRates'
  >,
  machines: Map<string, Machine>,
  operationId: string,
  rates: GanttJobOrder['rates'] | undefined,
  plannedRunS: number,
  plannedSetupS: number,
): GanttJobOrder {
  const equipment = job.equipmentId ? machines.get(job.equipmentId)?.code : undefined;
  if (job.equipmentId && !equipment) throw new Error('Assigned machine unavailable.');
  const frozen = job.frozenRates;
  const effectiveRates = frozen
    ? {
        ...frozen,
        cycleTimeEntry: { value: frozen.cycleTimeEntryValue, unit: frozen.cycleTimeEntryUnit },
        piecesPerCycle: Number(frozen.piecesPerCycle),
        cyclesPerPiece: Number(frozen.cyclesPerPiece),
      }
    : rates;
  if (!effectiveRates) throw new Error('Missing placement rates.');
  return {
    id: job.id,
    version: job.version,
    ...(job.softLock && { takenAt: job.softLock.takenAt, holderName: job.softLock.holderName }),
    toolId: job.toolId,
    ...(job.softLock?.mine && { reservedByMe: true }),
    ...(job.softLock &&
      !job.softLock.mine && {
        held: true,
        holderId: job.softLock.holderId,
        reservationId: job.softLock.reservationId,
      }),
    operationId,
    orderId: job.productionOrderId,
    ...timelineQuantity(job.quantity),
    ...(frozen && {
      frozenCounts: {
        piecesPerCycle: frozen.piecesPerCycle,
        cyclesPerPiece: frozen.cyclesPerPiece,
      },
    }),
    rates: effectiveRates,
    displayNumber: job.displayNumber,
    status:
      job.status === 'planned' ? 'planned' : job.status === 'finished' ? 'finished' : 'started',
    plannedRunS,
    plannedSetupS,
    ...(equipment && { equipment }),
  };
}

async function readChunk<T>(read: (limit: number) => Promise<T>) {
  for (const limit of [50, 250]) {
    try {
      return await read(limit);
    } catch (error) {
      if (!isPlanningRefusal(error, 'planning.board.range_too_large')) throw error;
    }
  }
  return read(5000);
}

type Placements = import('./timeline-chunk.graphql.ts').TimelineChunkQuery['planningBoard'];

function overflowField(error: unknown) {
  return CombinedGraphQLErrors.is(error)
    ? error.errors.find((e) => e.extensions?.errorCode === 'planning.board.range_too_large')
        ?.path?.[0]
    : undefined;
}

export function plantTimeline(
  client: ApolloClient,
  plant: string,
  data: TimelineFrameQuery,
  readOrder?: (orderId: string) => Promise<Placements>,
  refreshBoard?: () => void,
): GanttDataSource & {
  readonly loadBoard: NonNullable<GanttDataSource['loadBoard']>;
  readonly watchBoardRange: NonNullable<GanttDataSource['watchBoardRange']>;
  readonly boardRange: () => BoardRange | undefined;
  readonly loadedJobIds: ReadonlySet<string>;
  readonly reservations: Map<string, number>;
  readonly isPartial: () => boolean;
  readonly invalidate: (ids: readonly string[] | null) => void;
} {
  const knownOrders = new Set<string>();
  const permissions = data.coreViewer.plantPermissions;
  let orderCount: number | undefined;
  const loadedJobIds = new Set<string>();
  const reservations = new Map<string, number>();
  const orderOf = new Map<string, string>();
  const details = new Map<string, Pick<GanttOrder, 'operations' | 'jobOrders'>>();
  type Page = Awaited<ReturnType<GanttDataSource['loadRows']>>;
  const pages = new Map<string, Page>();
  const matches = new Map<string, Page>();
  const chunks = new Map<string, { from: number; to: number; jobs: readonly GanttJobOrder[] }>();
  const dirtyOrders = new Set<string>();
  const boardOrders = new Map<string, GanttOrder>();
  let unplaced: Map<string, Set<string>> | undefined;
  const changedBoardOrders = new Set<string>();
  let patching: Promise<void> | undefined;
  let search: string | undefined;
  let generation = 0;
  type WatchRange = NonNullable<GanttDataSource['watchBoardRange']>;
  let watched: Parameters<WatchRange> | undefined;
  let active: BoardRange | undefined;
  let reading = 0;
  async function track<T>(read: () => Promise<T>) {
    active = undefined;
    reading++;
    const revision = generation;
    try {
      return await read();
    } finally {
      if (revision === generation) reading--;
    }
  }
  const watchBoardRange: WatchRange = (...screen) => {
    watched = screen;
    active = undefined;
    return () => {
      if (watched !== screen) return;
      watched = undefined;
      active = undefined;
    };
  };
  function boardRange() {
    // A search can finish after the filter closes without another screen render.
    // Build the snapshot on the next poll and reuse it only until the next read.
    if (
      !watched ||
      reading ||
      !unplaced ||
      !chunks.size ||
      dirtyOrders.size ||
      changedBoardOrders.size
    )
      return;
    if (active) return active;
    const [fromMs, toMs, screenJobs, screenOrders] = watched;
    // Both the screen and this source retain chunks for later scrolling.
    // A gap between them can cause an extra refresh, never a missed arrival.
    const retained = [...chunks.values()];
    // orderOf also knows evicted jobs so an incoming move can patch the right order.
    // Only the records still held by a reader can become stale on an outside move.
    const orders = new Set<string>();
    const jobs = new Set<string>();
    function retain(rows: readonly GanttJobOrder[]) {
      for (const job of rows) {
        jobs.add(job.id);
        orders.add(job.orderId);
      }
    }
    function retainOrder(order: GanttOrder) {
      orders.add(order.id);
      retain(order.jobOrders);
    }
    retain(screenJobs);
    for (const chunk of retained) retain(chunk.jobs);
    for (const order of screenOrders) retainOrder(order);
    for (const order of boardOrders.values()) retainOrder(order);
    for (const [id, detail] of details) {
      orders.add(id);
      retain(detail.jobOrders);
    }
    for (const cache of [matches, pages])
      for (const page of cache.values()) for (const order of page.orders) retainOrder(order);
    for (const [id, waiting] of unplaced) {
      orders.add(id);
      for (const job of waiting) jobs.add(job);
    }
    active = {
      from: new Date(Math.min(fromMs, ...retained.map((chunk) => chunk.from))).toISOString(),
      to: new Date(Math.max(toMs, ...retained.map((chunk) => chunk.to))).toISOString(),
      hasJob: (id: string) => jobs.has(id),
      hasOrder: (id: string) => orders.has(id),
    };
    return active;
  }
  let jobsPerOrder = 4;
  const recentGanttPages: { jobs: number; operations: number }[] = [];
  let previousToolsPerJob = 1;
  let latestToolsPerJob = 1;
  let ganttToolsPerJob: number | undefined;
  let denseToolsPerOrder = 0;
  let assignmentsPerOrder: number | undefined;
  function invalidate(ids: readonly string[] | null) {
    generation++;
    watched = undefined;
    active = undefined;
    reading = 0;
    previousBoard = Promise.resolve();
    patching = undefined;
    // Unknown jobs may have entered a partially loaded range. A reconnect or a
    // structural change can also move orders across cursor boundaries.
    if (!ids || ids.some((id) => !orderOf.has(id))) {
      assignmentsPerOrder = undefined;
      boardOrders.clear();
      unplaced = undefined;
      changedBoardOrders.clear();
      pages.clear();
      matches.clear();
      chunks.clear();
      dirtyOrders.clear();
      details.clear();
      knownOrders.clear();
      orderCount = undefined;
      loadedJobIds.clear();
      reservations.clear();
      orderOf.clear();
      pending = undefined;
      return;
    }
    const changed = new Set(ids.map((id) => orderOf.get(id)));
    if (!readOrder) chunks.clear();
    for (const id of changed) {
      if (!id) continue;
      if (unplaced) changedBoardOrders.add(id);
      boardOrders.delete(id);
      details.delete(id);
      if (chunks.size) dirtyOrders.add(id);
    }
    for (const cache of [pages, matches]) {
      for (const [key, page] of cache)
        if (page.orders.some((order) => changed.has(order.id))) cache.delete(key);
    }
  }
  function remember(job: Pick<Job, 'id' | 'softLock' | 'productionOrderId'>) {
    loadedJobIds.add(job.id);
    orderOf.set(job.id, job.productionOrderId);
    if (job.softLock)
      reservations.set(job.id, Math.max(Date.now() + 5000, Date.parse(job.softLock.expiresAt)));
    else reservations.delete(job.id);
  }
  async function completeFrame() {
    // TimelineFrame asks for 25. Replace a full page in one read so a concurrent
    // edit cannot leave a mix of old and new exceptions in the same calculation.
    if (data.coreCalendarDeviations.length < 25) return data;
    const result = await client.query({
      query: TimelineDeviations,
      context: { queryDeduplication: false },
      fetchPolicy: 'no-cache',
    });
    if (!result.data) throw new Error('Missing calendar deviations.');
    return { ...data, coreCalendarDeviations: result.data.coreCalendarDeviations };
  }
  let pending: Promise<{ frame: GanttFrame; machines: Map<string, Machine> }> | undefined;
  function context() {
    if (pending) return pending;
    const request = Promise.all([machinesAt(client), completeFrame()]).then(([machines, full]) => ({
      machines,
      frame: frameOf(plant, full, machines),
    }));
    pending = request;
    void request.catch(() => {
      if (pending === request) pending = undefined;
    });
    return request;
  }
  const loadRows: GanttDataSource['loadRows'] = async (filter, page, options) => {
    const revision = generation;
    const pageSize = options?.fullPages || options?.summariesOnly ? ganttPageSize : 20;
    const cache = filter.search ? matches : pages;
    if (filter.search && search !== filter.search) {
      matches.clear();
      search = filter.search;
    }
    const withJobsOnly = options?.withJobsOnly ?? false;
    const key = JSON.stringify([filter, page, pageSize, options?.summariesOnly, withJobsOnly]);
    const cached = options?.orderIds ? undefined : cache.get(key);
    if (cached) return cached;
    const [{ frame, machines }, result] = await Promise.all([
      context(),
      client.query({
        query: withJobsOnly ? TimelineBoardRows : TimelineRows,
        // A refresh must not join an identical request started before the event.
        context: { queryDeduplication: false },
        variables: {
          // Bound the number of job summaries needed for one page.
          ...page,
          ...('first' in page
            ? { first: Math.min(page.first, pageSize) }
            : { last: Math.min(page.last, pageSize) }),
          search: filter.search,
          // Board batches and its order search keep the default number order.
          ...(!withJobsOnly && {
            orderBy: [{ field: 'DEADLINE' }, { field: 'PRIORITY' }, { field: 'NUMBER' }],
          }),
          ...(options?.orderIds && { orderIds: [...options.orderIds] }),
          withJobsOnly,
          showArticle: permissions.includes('core.article:read'),
        },
        fetchPolicy: 'no-cache',
      }),
    ]);
    if (revision !== generation) throw new Error('Superseded order page.');
    if (!result.data) throw new Error('Missing order rows.');
    const { edges, pageInfo, totalCount } = result.data.planningGanttRows;
    if (totalCount > ganttMaxOrders) throw new PlanningRefusal('planning.gantt.too_many_orders');
    const orderIds = edges.flatMap(({ node: { order } }) =>
      order.status === 'released' && !details.has(order.id) ? [order.id] : [],
    );
    const byOrder = new Map<string, Job[]>();
    if (!options?.summariesOnly && orderIds.length) {
      const allowed =
        permissions.includes('core.routing:read') && permissions.includes('core.equipment:read');
      const showTools =
        allowed &&
        permissions.includes('core.article:read') &&
        permissions.includes('core.tool:read');
      const gantt = showTools && !options?.fullPages && !withJobsOnly;
      const maxTools = 5000;
      const wider = gantt ? 5 : 4;
      // The Gantt pays for 63 small pages twice on reconnect. Remember recurring
      // peaks up to five choices per job, but let larger outliers age out.
      const boardBound = withJobsOnly && assignmentsPerOrder === undefined ? 5 : 1;
      const toolEstimate = gantt ? (ganttToolsPerJob ?? wider) : boardBound;
      const initialToolBound = Math.max(previousToolsPerJob, latestToolsPerJob, toolEstimate);
      let toolBound = initialToolBound;
      // Several jobs may share one source operation. Only full Gantt pages
      // should inherit a peak, and only for the list that actually grew.
      const fullGantt = gantt && orderIds.length === pageSize;
      // One more operation costs less than retrying a whole page when a peak recurs
      // after the recent pages have expired. Include its machines and tools too.
      const spare = fullGantt ? 1 : 0;
      const baseline = orderIds.length * 4 + spare;
      let initial = gantt ? baseline : Math.max(100, orderIds.length * jobsPerOrder);
      let recentJobs = 0;
      if (fullGantt) {
        for (const page of recentGanttPages) {
          recentJobs = Math.max(recentJobs, page.jobs);
          initial = Math.max(initial, page.operations);
        }
      }
      async function readBatch(
        ids: string[],
        mode: 'estimate' | 'wide' | 'split' | 'tools' | 'singleToolList' = 'estimate',
      ): Promise<void> {
        if (revision !== generation) throw new Error('Superseded order page.');
        // The reader pays for the requested bound even if many orders share
        // a routing. Widen only this request if either list overflows.
        const split = mode === 'split';
        // A tool overflow alone does not justify maximum job and machine reads
        // at every subdivision. Allow one 100-operation order plus five per sibling.
        const dividingTools = mode === 'tools';
        const singleToolList = mode === 'singleToolList';
        const learned = dividingTools && !gantt && denseToolsPerOrder > 0;
        const bound = learned
          ? ids.length * jobsPerOrder
          : dividingTools || singleToolList
            ? 100 + (ids.length - 1) * 5
            : initial;
        const showAssignments = !split && allowed;
        const estimate =
          mode === 'estimate' && assignmentsPerOrder !== undefined
            ? assignmentsPerOrder * ids.length + spare * 3
            : bound * 3;
        const assignmentLimit = showAssignments ? Math.min(bound * 3, estimate) : 1;
        // Keep room for dense routings as groups shrink. Only an individual
        // order that exceeds this estimate needs the full tool read.
        const toolLimit = learned
          ? Math.min(maxTools, ids.length * denseToolsPerOrder)
          : dividingTools
            ? bound * 3
            : split || singleToolList
              ? maxTools
              : Math.min(maxTools, initial * toolBound);
        try {
          // The largest job and assignment selections exceed the cost limit together.
          let overrides: readonly Assignment[] | undefined;
          if (split && allowed) {
            const result = await client.query({
              query: TimelineAssignments,
              context: { queryDeduplication: false },
              variables: { orderIds: ids, assignmentLimit: 5000 },
              fetchPolicy: 'no-cache',
            });
            if (!result.data) throw new Error('Missing machine assignments.');
            overrides = result.data.planningGanttAssignments;
          }
          if (revision !== generation) throw new Error('Superseded order page.');
          const readJobs = (includeTools: boolean) =>
            client.query({
              query: TimelineJobs,
              context: { queryDeduplication: false },
              variables: {
                orderIds: ids,
                jobLimit: split
                  ? 2000
                  : dividingTools || singleToolList
                    ? bound
                    : Math.max(initial, recentJobs),
                assignmentLimit,
                showAssignments,
                showTools: includeTools,
                toolLimit: includeTools ? toolLimit : 1,
              },
              fetchPolicy: 'no-cache',
            });
          const batch = await readJobs(showTools).catch((error: unknown) => {
            // A single order cannot be divided further. Keep the saved tool ID,
            // but omit choices so moves that need an unreadable rate stay blocked.
            if (
              revision !== generation ||
              (!split && !singleToolList) ||
              ids.length !== 1 ||
              !showTools ||
              !isPlanningRefusal(error, 'planning.board.range_too_large')
            )
              throw error;
            const field = overflowField(error);
            if (field !== undefined && field !== 'planningGanttTools') throw error;
            return readJobs(false);
          });
          if (revision !== generation) throw new Error('Superseded order page.');
          if (!batch.data) throw new Error('Missing order jobs.');
          const rates = overrides ?? batch.data.planningGanttAssignments;
          if (rates && (assignmentsPerOrder === undefined || mode !== 'estimate'))
            assignmentsPerOrder = Math.max(1, Math.ceil(rates.length / ids.length));
          const assignments = Map.groupBy(
            rates ?? [],
            (assignment) => assignment.routingOperationId,
          );
          const jobRows = batch.data.planningGanttJobs;
          // A full board page may never fit. Learn from a successful group,
          // excluding single-order outliers, and reuse it across invalidations.
          if (dividingTools && !gantt && ids.length > 1 && batch.data.planningGanttTools) {
            const perOrder = Math.ceil(batch.data.planningGanttTools.length / ids.length);
            denseToolsPerOrder = perOrder * pageSize > maxTools ? perOrder : 0;
          }
          if (!gantt && !split && jobRows.length > Math.max(100, ids.length * 4)) jobsPerOrder = 5;
          let operationBound = initial;
          if (fullGantt && !split) {
            // Cover a peak every third page, then retire it after three lighter pages.
            const operations = new Set(jobRows.map((job) => job.sourceOperationId)).size;
            operationBound = Math.max(baseline, operations);
            recentGanttPages.push({ jobs: jobRows.length, operations });
            if (recentGanttPages.length > 3) recentGanttPages.shift();
          }
          // A short final page and a one-order refresh do not represent a
          // full page. Keep the last full pages for the next board load.
          if (batch.data.planningGanttTools && !split && ids.length === pageSize) {
            previousToolsPerJob = latestToolsPerJob;
            latestToolsPerJob = Math.max(
              1,
              Math.ceil(batch.data.planningGanttTools.length / operationBound),
            );
            if (gantt) {
              // After a retry, keep its successful bound even if the next
              // page has one more choice per job than the current page.
              const learned = toolBound > toolEstimate ? wider : latestToolsPerJob;
              ganttToolsPerJob = Math.max(ganttToolsPerJob ?? 1, Math.min(wider, learned));
            }
          }
          const tools =
            batch.data.planningGanttTools &&
            Map.groupBy(batch.data.planningGanttTools, (choice) => choice.routingOperationId);
          for (const job of jobRows) {
            const jobs = byOrder.get(job.productionOrderId) ?? [];
            jobs.push({
              ...job,
              ...(tools && { tools: tools.get(job.sourceOperationId) ?? [] }),
              ...(rates && { assignments: assignments.get(job.sourceOperationId) ?? [] }),
            });
            byOrder.set(job.productionOrderId, jobs);
          }
        } catch (error) {
          if (revision !== generation) throw new Error('Superseded order page.');
          if (!isPlanningRefusal(error, 'planning.board.range_too_large')) throw error;
          // All three lists share a refusal code. If the path is missing,
          // probe tools first without also paying for more jobs and machines.
          const field = overflowField(error);
          if (learned && field !== 'planningGanttTools') {
            denseToolsPerOrder = 0;
            return readBatch(ids, 'tools');
          }
          if (
            dividingTools &&
            ids.length === 1 &&
            (field === undefined || field === 'planningGanttTools')
          )
            return readBatch(ids, 'singleToolList');
          if (gantt && !split && toolBound >= wider && initial < ids.length * 5) {
            // A fifth operation can overflow all three lists at once.
            initial = ids.length * 5;
            return readBatch(ids, 'wide');
          }
          if (
            !split &&
            !dividingTools &&
            showTools &&
            toolLimit < maxTools &&
            (field === undefined || field === 'planningGanttTools')
          ) {
            // A widened jobs read has already paid for one retry.
            toolBound =
              toolBound < wider && mode !== 'wide' ? wider : Math.ceil(maxTools / initial);
            return readBatch(ids, mode);
          }
          // Once a tool retry also overflows, subdivide instead of widening
          // all three lists again when the server omits or changes the path.
          const canWiden = !split && (toolBound === initialToolBound || ids.length === 1);
          if (field !== 'planningGanttTools' && canWiden && initial < ids.length * 5) {
            initial = ids.length * 5;
            return readBatch(ids, 'wide');
          }
          if (
            field !== 'planningGanttTools' &&
            canWiden &&
            showAssignments &&
            assignmentLimit < bound * 3
          )
            return readBatch(ids, 'wide');
          if (ids.length === 1) {
            if (split) throw error;
            return readBatch(ids, 'split');
          }
          const middle = Math.ceil(ids.length / 2);
          const next =
            showTools &&
            (dividingTools ||
              (!split && (field === 'planningGanttJobs' || field === 'planningGanttAssignments')) ||
              (toolLimit === maxTools &&
                (field === 'planningGanttTools' || (!split && field === undefined))))
              ? 'tools'
              : 'split';
          await readBatch(ids.slice(0, middle), next);
          await readBatch(ids.slice(middle), next);
        }
      }
      if (showTools && !gantt && denseToolsPerOrder && orderIds.length > 1) {
        const groups = Math.ceil((orderIds.length * denseToolsPerOrder) / maxTools);
        const size = Math.ceil(orderIds.length / groups);
        for (let i = 0; i < orderIds.length; i += size)
          await readBatch(orderIds.slice(i, i + size), 'tools');
      } else await readBatch(orderIds);
    }
    if (revision !== generation) throw new Error('Superseded order page.');
    if (!filter.search && !filter.lateOnly && !options?.summariesOnly && !options?.orderIds) {
      orderCount = totalCount;
      for (const { node } of edges) knownOrders.add(node.order.id);
    }
    function jobsOf(id: string) {
      if (options?.summariesOnly) return { operations: [], jobOrders: [] };
      const saved = details.get(id);
      if (saved) return saved;
      const operations = new Map<string, GanttOperation>();
      const jobOrders = (byOrder.get(id) ?? [])
        .filter((j) => j.status !== 'cancelled')
        .map((job) => {
          remember(job);
          const { row, step } = releasedJob(job, data.planningTimelineSettings, machines);
          operations.set(step.id, step);
          return row.equipment ? { ...row, awaitingPlacement: true as const } : row;
        });
      const value = { operations: [...operations.values()], jobOrders };
      details.set(id, value);
      return value;
    }
    const orders = edges.map(({ node }): GanttOrder => {
      const { firstSetupStartAt, lastEndAt } = node;
      const order: TimelineOrder = node.order;
      if (order.status !== 'planned' && order.status !== 'released')
        throw new Error('Unknown order status.');
      return {
        id: order.id,
        ...(firstSetupStartAt &&
          lastEndAt && {
            span: { fromMs: Date.parse(firstSetupStartAt), toMs: Date.parse(lastEndAt) },
          }),
        number: order.number,
        ...(order.parentOrder && { parentOrder: order.parentOrder }),
        article: order.article?.code ?? 'Article unavailable',
        ...(order.article && {
          articleName: order.article.nameTranslation ?? { text: order.article.name },
        }),
        ...timelineQuantity(order.quantity),
        status: order.status,
        ...(order.routingSnapshotStatus === 'missing' && { missingOperations: true as const }),
        priority: order.priority ?? null,
        color: 'palette-1',
        owner: 'northmes',
        ...jobsOf(order.id),
        ...deadline(order, frame),
      };
    });
    const { startCursor, endCursor, hasNextPage, hasPreviousPage } = pageInfo;
    const answer = {
      frame,
      orders,
      totalCount,
      pageInfo: {
        hasNextPage,
        hasPreviousPage,
        ...(startCursor && { startCursor }),
        ...(endCursor && { endCursor }),
      },
    };
    if (!options?.orderIds && (!filter.search || search === filter.search)) cache.set(key, answer);
    return answer;
  };
  async function loadBoardFrame(): Promise<Page> {
    const { frame } = await context();
    return {
      frame,
      orders: [],
      totalCount: 0,
      pageInfo: { hasNextPage: false, hasPreviousPage: false },
    };
  }
  async function unplacedOrders(revision: number) {
    const ids = new Map<string, Set<string>>();
    const jobs = new Set<string>();
    const seen = new Set<string>();
    let after: string | null = null;
    const read = (after: string | null) =>
      client.query({
        query: TimelineUnplaced,
        variables: { first: ganttPageSize, after },
        context: { queryDeduplication: false },
        fetchPolicy: 'no-cache',
      });
    for (;;) {
      const result = await read(after);
      if (revision !== generation) throw new Error('Superseded board.');
      if (!result.data) throw new Error('Missing unplaced jobs.');
      const { edges, pageInfo } = result.data.planningUnplacedJobOrders;
      for (const { node } of edges) {
        if (jobs.has(node.id)) throw new Error('Unplaced jobs changed during paging.');
        jobs.add(node.id);
        const waiting = ids.get(node.productionOrderId) ?? new Set<string>();
        waiting.add(node.id);
        ids.set(node.productionOrderId, waiting);
      }
      if (ids.size > ganttMaxOrders) throw new PlanningRefusal('planning.gantt.too_many_orders');
      if (jobs.size > 5000 || (jobs.size === 5000 && pageInfo.hasNextPage))
        throw new PlanningRefusal('planning.board.range_too_large');
      if (!pageInfo.hasNextPage) return ids;
      after = pageInfo.endCursor;
      if (!after || !edges.length || seen.has(after)) throw new Error('Invalid unplaced cursor.');
      seen.add(after);
    }
  }
  // Serialize overlapping scroll requests so each missing order is fetched once.
  let previousBoard: Promise<void> = Promise.resolve();
  function loadBoard(orderIds: readonly string[]) {
    const revision = generation;
    const result = previousBoard.then(async () => {
      if (revision !== generation) throw new Error('Superseded board.');
      const [base, waiting] = await Promise.all([
        loadBoardFrame(),
        unplaced ?? unplacedOrders(revision),
      ]);
      if (revision !== generation) throw new Error('Superseded board.');
      unplaced = waiting;
      // Recheck the whole changed order. Its last unplaced job may have moved
      // away, or a previously placed sibling may now belong in Not placed.
      const wanted = new Set([...waiting.keys(), ...orderIds]);
      if (wanted.size > ganttMaxOrders + changedBoardOrders.size)
        throw new PlanningRefusal('planning.gantt.too_many_orders');
      const missing = [...new Set([...changedBoardOrders, ...wanted])].filter(
        (id) => !boardOrders.has(id),
      );
      const received = new Map<string, GanttOrder>();
      for (let start = 0; start < missing.length; start += ganttPageSize) {
        const batch = missing.slice(start, start + ganttPageSize);
        const page = await loadRows(
          {},
          { first: batch.length },
          { fullPages: true, withJobsOnly: true, orderIds: batch },
        );
        if (revision !== generation) throw new Error('Superseded board.');
        if (
          page.pageInfo.hasNextPage ||
          page.orders.some((order) => !batch.includes(order.id) || !order.jobOrders.length)
        )
          throw new Error('Board orders changed during loading.');
        for (const order of page.orders) received.set(order.id, order);
      }
      const newlyPlaced: string[] = [];
      for (const id of missing) {
        const order = received.get(id);
        // A cancelled last job removes the order from withJobsOnly.
        if (!order) {
          waiting.delete(id);
          continue;
        }
        boardOrders.set(id, order);
        const remaining = new Set<string>();
        for (const job of order.jobOrders) {
          if (job.equipment) {
            if (waiting.get(id)?.has(job.id)) newlyPlaced.push(job.id);
          } else if (job.status !== 'finished') remaining.add(job.id);
        }
        if (remaining.size) waiting.set(id, remaining);
        else waiting.delete(id);
      }
      changedBoardOrders.clear();
      // The view chose its orders from older chunks. Refresh those chunks and
      // let the view select again before it can enable edits. Consume each
      // transition once, even when the new placement is outside the buffer.
      if (newlyPlaced.length && chunks.size) {
        invalidate(newlyPlaced);
        refreshBoard?.();
        throw new Error('Superseded board.');
      }
      const selected = new Set([...waiting.keys(), ...orderIds]);
      if (selected.size > ganttMaxOrders)
        throw new PlanningRefusal('planning.gantt.too_many_orders');
      const orders: GanttOrder[] = [];
      let waitingJobs = 0;
      for (const id of selected) {
        const order = boardOrders.get(id);
        if (!order) continue;
        orders.push(order);
        for (const job of order.jobOrders) {
          if (!job.equipment && job.status !== 'finished') waitingJobs++;
        }
      }
      if (waitingJobs > 5000) throw new PlanningRefusal('planning.board.range_too_large');
      for (const id of boardOrders.keys()) {
        if (selected.has(id)) continue;
        boardOrders.delete(id);
        details.delete(id);
      }
      return { ...base, orders, totalCount: orders.length };
    });
    previousBoard = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }
  function placed(job: Placements[number], frame: GanttFrame, machines: Map<string, Machine>) {
    remember(job);
    if (job.plannedRunS == null || job.plannedSetupS == null)
      throw new Error('Missing placement durations.');
    const row = timelineRow(
      job,
      machines,
      job.productionOrderOperationId,
      undefined,
      job.plannedRunS,
      job.plannedSetupS,
    );
    if (!job.setupStartAt || !job.runStartAt || !job.endAt || !row.equipment)
      throw new Error('Incomplete placement.');
    const span = {
      setupStartMs: Date.parse(job.setupStartAt),
      runStartMs: Date.parse(job.runStartAt),
      endMs: Date.parse(job.endAt),
    };
    const windows = openWindows(
      frame.calendar,
      frame.plant.timeZone,
      { fromMs: span.setupStartMs, toMs: span.endMs },
      row.equipment,
    );
    return { ...row, placement: placementWithSegments(row, span, windows) };
  }
  // One read per changed order covers both the old and new ranges. Publish
  // every cached chunk together, including chunks the job just entered.
  async function patchChunks(revision: number) {
    if (!readOrder) return;
    const { frame, machines } = await context();
    const updates: GanttJobOrder[] = [];
    for (const id of [...dirtyOrders]) {
      if (revision !== generation) throw new Error('Superseded timeline chunk.');
      const jobs = await readOrder(id);
      if (revision !== generation) throw new Error('Superseded timeline chunk.');
      for (const job of jobs) {
        if (job.productionOrderId !== id) throw new Error('Unexpected placement order.');
        if (job.setupStartAt === null && job.endAt === null && !job.equipmentId) continue;
        updates.push(placed(job, frame, machines));
      }
    }
    for (const chunk of chunks.values()) {
      const jobs = chunk.jobs.filter((job) => !dirtyOrders.has(job.orderId));
      for (const job of updates) {
        const span = job.placement;
        if (span && span.setupStartMs < chunk.to && span.endMs > chunk.from) jobs.push(job);
      }
      chunk.jobs = jobs.sort(
        (a, b) =>
          (a.placement?.setupStartMs ?? 0) - (b.placement?.setupStartMs ?? 0) ||
          a.id.localeCompare(b.id),
      );
    }
    // A realtime refresh already reconciled these placements. Keep the order
    // until its metadata tells us which siblings still belong in Not placed.
    for (const job of updates) unplaced?.get(job.orderId)?.delete(job.id);
    dirtyOrders.clear();
  }
  const loadChunk: GanttDataSource['loadChunk'] = async (from, to) => {
    const revision = generation;
    const key = `${from}/${to}`;
    let chunk = chunks.get(key);
    if (!chunk) {
      const [{ frame, machines }, result] = await Promise.all([
        context(),
        readChunk((jobLimit) => {
          if (revision !== generation) throw new Error('Superseded timeline chunk.');
          return client.query({
            query: TimelineChunk,
            context: { queryDeduplication: false },
            variables: { from, to, jobLimit },
            fetchPolicy: 'no-cache',
          });
        }),
      ]);
      if (revision !== generation) throw new Error('Superseded timeline chunk.');
      if (!result.data) throw new Error('Missing timeline chunk.');
      chunk = {
        from: Date.parse(from),
        to: Date.parse(to),
        jobs: result.data.planningBoard.map((job) => placed(job, frame, machines)),
      };
    } else if (dirtyOrders.size) {
      patching ??= patchChunks(revision).finally(() => {
        if (revision === generation) patching = undefined;
      });
      await patching;
      if (revision !== generation) throw new Error('Superseded timeline chunk.');
    }
    // Retain a bounded working set even when scrolling indefinitely.
    chunks.delete(key);
    chunks.set(key, chunk);
    if (chunks.size > 32) {
      const oldest = chunks.keys().next().value;
      if (oldest) chunks.delete(oldest);
    }
    if (chunk.jobs.length > 5000) throw new PlanningRefusal('planning.board.range_too_large');
    return { jobOrders: chunk.jobs };
  };
  return {
    loadBoardFrame: () => track(loadBoardFrame),
    loadBoard: (ids) => track(() => loadBoard(ids)),
    watchBoardRange,
    boardRange,
    invalidate,
    loadedJobIds,
    isPartial: () => orderCount === undefined || knownOrders.size < orderCount,
    reservations,
    loadRows: (...args) => track(() => loadRows(...args)),
    loadChunk: (...args) => track(() => loadChunk(...args)),
    load: ({ filter, from, to }) =>
      track(async () => {
        let page = await loadRows(filter, { first: ganttPageSize });
        const orders = [...page.orders];
        while (page.pageInfo.hasNextPage && page.pageInfo.endCursor) {
          page = await loadRows(filter, { first: ganttPageSize, after: page.pageInfo.endCursor });
          orders.push(...page.orders);
        }
        const placed = new Map(
          (await loadChunk(from, to, filter)).jobOrders.map((job) => [job.id, job]),
        );
        const base = {
          ...page.frame,
          productionOrders: orders.map((order) => ({
            ...order,
            jobOrders: order.jobOrders.map((job) => ({ ...job, ...placed.get(job.id) })),
          })),
        };
        return {
          ...base,
          analysis: analyzeGantt(base, { fromMs: Date.parse(from), toMs: Date.parse(to) }),
        };
      }),
  };
}
