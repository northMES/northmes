// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { DATABASE, type ScopedDatabase } from '@northmes/sdk/data';
import { DomainError } from '@northmes/sdk/errors';
import { type InferResult, sql, type Transaction } from 'kysely';
import { z } from 'zod';
import type { SnapshotDatabase } from '../../../db/scoped-database.ts';
import {
  assignmentsForPlanning,
  planningMachineCodes,
  planningTimeZone,
  readIn,
  requestScope,
  reservationHolderName,
  searchablePlantArticles,
  toolsForPlanning,
  workloadClock,
} from '../../core/public-api.ts';
import { type GanttRowArgs, ganttRowList } from '../api/job-order/queries/gantt-row.list.ts';
import { type JobOrderArgs, jobOrderList } from '../api/job-order/queries/job-order.list.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { type DraftScope, draftRows, draftScope } from './draft.service.ts';
import { invalidInput, plantRequired } from './input-error.ts';
import {
  deadlines,
  lateFactsForOrders,
  type OrderTimingCache,
  orderTimings,
} from './late-facts.ts';
import { recordColumns } from './production-order.service.ts';
import { savedWorkload } from './saved-workload.ts';

// A calendar quarter may include a fall clock change. Allow one extra day.
const maxChunkMs = 93 * 86_400_000;
const maxJobs = 5000;
const jobLimit = z.number().int().min(1).max(maxJobs);
const ganttMaxOrders = 1250;
const ganttOrderIds = z.array(z.uuid()).min(1).max(100);

function checkGanttSize(count: number) {
  if (count > ganttMaxOrders)
    throw new DomainError({
      code: 'planning.gantt.too_many_orders',
      status: HttpStatus.BAD_REQUEST,
      message: 'Narrow the order search to 1,250 orders or fewer.',
    });
}

const machine = z.union([z.uuid(), z.literal('none')]);
const jobStatus = z.enum(['planned', 'active', 'paused', 'finished', 'cancelled']);
const jobFilters = z
  .object({
    withMyDraft: z.boolean().optional(),
    productionOrderId: z.uuid().nullish(),
    equipmentId: machine.nullish(),
    equipmentIds: z.array(machine).min(1).max(2000).nullish(),
    articleIds: z.array(z.uuid()).min(1).max(2000).nullish(),
    statuses: z.array(jobStatus).min(1).max(5).nullish(),
    articleId: z.uuid().nullish(),
    late: z.boolean().nullish(),
    status: jobStatus.nullish(),
  })
  .refine(
    (f) =>
      !(
        (f.equipmentId && f.equipmentIds) ||
        (f.articleId && f.articleIds) ||
        (f.status && f.statuses)
      ),
  );
type JobFilter = Omit<z.input<typeof jobFilters>, 'status' | 'statuses'> & {
  status?: string | null;
  statuses?: string[] | null;
};
const facetField = z.enum(['article', 'equipment', 'status']);
export type JobFacetRequest = { filter: JobFilter; field: string; search?: string | null };
const chunkInput = z.object({
  first: jobLimit,
  from: z.date(),
  to: z.date(),
  equipmentIds: z.array(z.uuid()).max(2000).nullish(),
});

function parseOrderIds(ids: readonly string[]) {
  const parsed = ganttOrderIds.safeParse(ids);
  if (!parsed.success)
    throw invalidInput(
      'planning.gantt.invalid_order_ids',
      'Choose one to 100 production orders.',
      'orderIds',
    );
  return parsed.data;
}

function oversized() {
  return new DomainError({
    code: 'planning.board.range_too_large',
    status: HttpStatus.BAD_REQUEST,
    message: 'Zoom in or choose fewer machines to load this part of the board.',
  });
}

function jobsAt(tx: Transaction<PlanningDatabase>, plantId: string, draft?: DraftScope) {
  const jobs = tx
    .selectFrom('planning.job_order_detail')
    .where('scope_id', '=', plantId)
    .select([
      'id',
      'version',
      'quantity',
      'status',
      'name',
      'sequence',
      'frozen_rates as frozenRates',
      'display_number as displayNumber',
      'production_order_id as productionOrderId',
      'production_order_operation_id as productionOrderOperationId',
      'source_operation_id as sourceOperationId',
      'source_operation_version as sourceOperationVersion',
      'cycle_time_s as cycleTimeS',
      'operation_status as operationStatus',
      'cycle_time_entry as cycleTimeEntry',
      'retool_time_entry as retoolTimeEntry',
      'fixed_time_entry as fixedTimeEntry',
      'lead_time_entry as leadTimeEntry',
    ]);
  if (!draft)
    return jobs.select([
      'planned_setup_s as plannedSetupS',
      'planned_run_s as plannedRunS',
      'tool_id as toolId',
      'equipment_id as equipmentId',
      'setup_start_at as setupStartAt',
      'run_start_at as runStartAt',
      'end_at as endAt',
      sql<string | null>`null`.as('draftStatus'),
      sql<string | null>`null`.as('draftSplitQuantity'),
    ]);
  const moves = sql<{ moved_id: string }>`(select "jobOrderId" as moved_id,
    "plannedSetupS" as setup_s, "plannedRunS" as run_s,
    "equipmentId" as machine, "toolId" as tool, "setupStartAt" as start_at, "runStartAt" as run_at,
    "endAt" as finish_at, status as draft_status, quantity as split_quantity
    from (${draftRows(draft)}) changes)`;
  return jobs
    .leftJoin(moves.as('move'), 'move.moved_id', 'id')
    .select([
      sql<number | null>`coalesce(move.setup_s, planned_setup_s)`.as('plannedSetupS'),
      sql<number | null>`coalesce(move.run_s, planned_run_s)`.as('plannedRunS'),
      sql<string | null>`coalesce(move.machine, equipment_id)`.as('equipmentId'),
      sql<string | null>`case when move.machine is null then tool_id else move.tool end`.as(
        'toolId',
      ),
      sql<Date | null>`coalesce(move.start_at, setup_start_at)`.as('setupStartAt'),
      sql<Date | null>`coalesce(move.run_at, run_start_at)`.as('runStartAt'),
      sql<Date | null>`coalesce(move.finish_at, end_at)`.as('endAt'),
      sql<string | null>`move.draft_status`.as('draftStatus'),
      sql<string | null>`move.split_quantity`.as('draftSplitQuantity'),
    ]);
}

export const operationColumns = [
  'id',
  'version',
  'is_locked as isLocked',
  'quantity',
  'pieces_per_cycle as piecesPerCycle',
  'cycles_per_piece as cyclesPerPiece',
  'send_ahead_quantity as sendAheadQuantity',
  'retool_time_s as retoolTimeS',
  'fixed_time_s as fixedTimeS',
  'lead_time_s as leadTimeS',
  'oee_target_ratio as oeeTargetRatio',
] as const;

@Injectable()
export class JobOrderService {
  constructor(@Inject(DATABASE) private readonly db: SnapshotDatabase<PlanningDatabase>) {}

  async reservations(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    const { rows } = await readIn(scope, () =>
      this.db.transaction((tx) =>
        sql<{
          id: string;
          reservationId: string;
          holderId: string;
          holderName: string | null;
          takenAt: Date;
          expiresAt: Date;
          mine: boolean;
        }>`
      select production_order_id as id,id as "reservationId",holder_user_id as "holderId",taken_at as "takenAt",
        ${reservationHolderName(sql<string>`l.holder_user_id`)} as "holderName",
        expires_at as "expiresAt",holder_user_id=${scope.principal.userId} as mine
      from planning.soft_lock l where scope_id=${plant} and expires_at>statement_timestamp() and production_order_id=any(${ids}::uuid[])`.execute(
          tx,
        ),
      ),
    );
    const active = new Map(rows.map((row) => [row.id, row]));
    return ids.map((id) => active.get(id) ?? null);
  }

  async assignments(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    requestScope('core.routing:read');
    requestScope('core.equipment:read');
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    const rows = await readIn(scope, () =>
      this.db.transaction((tx) => assignmentsForPlanning(tx, plant, ids)),
    );
    const groups = Map.groupBy(rows, (row) => row.routingOperationId);
    return ids.map((id) => groups.get(id) ?? []);
  }

  async operations(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    const records = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.production_order_operation')
          .select(operationColumns)
          .where('scope_id', '=', plant)
          .where('id', 'in', ids)
          .execute(),
      ),
    );
    const byId = new Map(records.map((row) => [row.id, row]));
    return ids.map((id) => byId.get(id) ?? null);
  }

  rows(args: GanttRowArgs, withJobsOnly = false, orderIds?: readonly string[] | null) {
    const scope = requestScope('planning.productionOrder:read');
    const requireJob = z.boolean().parse(withJobsOnly);
    const ids = orderIds == null ? [] : parseOrderIds(orderIds);
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    return readIn(scope, async () => {
      const filtered = (tx: Transaction<PlanningDatabase>) =>
        tx
          .selectFrom('planning.production_order')
          .select(recordColumns)
          .where('scope_id', '=', plant)
          .$if(ids.length > 0, (q) => q.where('id', 'in', ids))
          .$if(requireJob, (q) =>
            q.where(
              'id',
              'in',
              tx
                .selectFrom('planning.job_order_detail')
                // Deduplicate once. Before autoanalyze a semi-join can scan all jobs per order.
                .distinct()
                .select('production_order_id')
                .where('scope_id', '=', plant)
                .where('status', '!=', 'cancelled'),
            ),
          );
      const directions = new Map(args.orderBy?.map(({ field, direction }) => [field, direction]));
      if (directions.has('DEADLINE') || directions.has('PRIORITY')) {
        return this.db.transaction(async (tx) => {
          // Resolve only the matching orders, before the list kit applies a cursor or a limit.
          const listed = ganttRowList.listed(filtered, args);
          const candidates = await listed(tx)
            .clearSelect()
            .select([
              'id',
              'priority',
              sql<string | null>`to_char(deadline_date,'YYYY-MM-DD')`.as('date'),
              sql<string | null>`to_char(deadline_time,'HH24:MI')`.as('time'),
            ])
            .limit(ganttMaxOrders + 1)
            .execute();
          checkGanttSize(candidates.length);
          const rules =
            directions.has('DEADLINE') && candidates.length
              ? await deadlines(tx, { plantId: plant, companyId: scope.companyId })
              : undefined;
          const missingDate = directions.get('DEADLINE') === 'DESC' ? '-infinity' : 'infinity';
          const missingPriority = directions.get('PRIORITY') === 'DESC' ? 0 : 10000;
          const dates = candidates.map(
            ({ date, time }) => rules?.resolve(date, time)?.toISOString() ?? missingDate,
          );
          type Keys = { order_id: string; deadline_key: Date; priority_key: number };
          type Derived = PlanningDatabase & { keys: Keys };
          const same: ScopedDatabase<Derived> = {
            transaction: (fn) => fn(tx.$extendTables<{ keys: Keys }>()),
          };
          const page = await ganttRowList.page(
            same,
            (t) =>
              t
                .selectFrom('planning.production_order')
                .innerJoin(
                  sql<Keys>`(select * from unnest(
                  ${candidates.map((o) => o.id)}::uuid[], ${dates}::timestamptz[],
                  ${candidates.map((o) => o.priority ?? missingPriority)}::integer[]
                ) as k(order_id, deadline_key, priority_key))`.as('keys'),
                  'keys.order_id',
                  'id',
                )
                .select(recordColumns)
                .where('scope_id', '=', plant),
            args,
          );
          return { ...page, count: async () => candidates.length };
        }, 'repeatable read');
      }
      const page = await ganttRowList.page(this.db, filtered, args);
      if (args.after != null || args.before != null) return page;
      const count = await page.count();
      checkGanttSize(count);
      return { ...page, count: async () => count };
    });
  }

  async spans(ids: readonly string[]) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    const spans = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.job_order_detail')
          .select(['production_order_id'])
          .select(({ fn }) => [
            fn.min('setup_start_at').as('setupStartAt'),
            fn.max('end_at').as('endAt'),
          ])
          .where('scope_id', '=', plant)
          .where('production_order_id', 'in', ids)
          .where('status', '!=', 'cancelled')
          .where('setup_start_at', 'is not', null)
          .where('end_at', 'is not', null)
          .groupBy('production_order_id')
          .execute(),
      ),
    );
    const byOrder = new Map(spans.map((span) => [span.production_order_id, span]));
    return ids.map((id) => byOrder.get(id) ?? null);
  }

  async pageTools(ids: readonly string[], first: number) {
    const scope = requestScope('planning.productionOrder:read');
    requestScope('core.routing:read');
    requestScope('core.article:read');
    requestScope('core.tool:read');
    const plant = scope.plantId;
    if (!plant || !jobLimit.safeParse(first).success)
      throw invalidInput(
        'planning.gantt.invalid_tool_limit',
        'Choose a plant and 1 to 5,000 tools.',
        plant ? 'first' : undefined,
      );
    const jobs = await this.pageJobs(ids, maxJobs);
    const operations = [...new Set(jobs.map((job) => job.sourceOperationId))];
    const rows = await readIn(scope, () =>
      this.db.transaction((tx) => toolsForPlanning(tx, plant, operations, first + 1)),
    );
    if (rows.length > first) throw oversized();
    return rows;
  }

  async pageAssignments(ids: readonly string[], first: number) {
    const scope = requestScope('planning.productionOrder:read');
    requestScope('core.routing:read');
    requestScope('core.equipment:read');
    const plant = scope.plantId;
    if (!plant || !jobLimit.safeParse(first).success)
      throw invalidInput(
        'planning.gantt.invalid_assignment_limit',
        'Choose a plant and 1 to 5,000 assignments.',
        plant ? 'first' : undefined,
      );
    const jobs = await this.pageJobs(ids, maxJobs);
    const operations = [...new Set(jobs.map((job) => job.sourceOperationId))];
    if (!operations.length) return [];
    const rows = await readIn(scope, () =>
      this.db.transaction((tx) => assignmentsForPlanning(tx, plant, operations, first + 1)),
    );
    if (rows.length > first) throw oversized();
    return rows;
  }

  async pageJobs(ids: readonly string[], first: number) {
    const orders = new Set(parseOrderIds(ids).map((id) => id.toLowerCase()));
    return (await this.forOrders([...orders], first, true)).flat();
  }

  async forOrders(ids: readonly string[], first: number, shared = false) {
    const scope = requestScope('planning.productionOrder:read');
    if (!jobLimit.safeParse(first).success)
      throw invalidInput('planning.job_order.invalid_limit', 'Choose 1 to 5,000 jobs.', 'first');
    const limit = shared ? first : Math.min(maxJobs, ids.length * first);
    const plant = scope.plantId;
    if (!plant) throw plantRequired();
    const jobs = await readIn(scope, () =>
      this.db.transaction((tx) =>
        tx
          .selectFrom('planning.job_order_detail')
          .select([
            'id',
            'version',
            'production_order_id as productionOrderId',
            'sequence',
            'display_number as displayNumber',
            'name',
            'quantity',
            'status',
            'equipment_id as equipmentId',
            'tool_id as toolId',
            'source_operation_id as sourceOperationId',
            'production_order_operation_id as productionOrderOperationId',
            'frozen_rates as frozenRates',
            'planned_setup_s as plannedSetupS',
            'planned_run_s as plannedRunS',
            'cycle_time_s as cycleTime',
            'cycle_time_entry as cycleTimeEntry',
            'retool_time_entry as retoolTimeEntry',
            'fixed_time_entry as fixedTimeEntry',
            'lead_time_entry as leadTimeEntry',
          ])
          .where('scope_id', '=', plant)
          .where('production_order_id', 'in', ids)
          .orderBy('production_order_id')
          .orderBy('sequence')
          .orderBy('id')
          .limit(limit + 1)
          .execute(),
      ),
    );
    const grouped = Map.groupBy(jobs, (job) => job.productionOrderId);
    if (jobs.length > limit || ids.some((id) => (grouped.get(id)?.length ?? 0) > first))
      throw new DomainError({
        code: 'planning.board.range_too_large',
        status: HttpStatus.BAD_REQUEST,
        message: 'Increase the job limit or request fewer production orders per page.',
      });
    return ids.map((id) => grouped.get(id) ?? []);
  }

  private workloadScope() {
    const scope = requestScope('planning.productionOrder:read');
    requestScope('core.calendar:read');
    requestScope('core.equipment:read');
    const plant = scope.plantId;
    if (!plant)
      throw new DomainError({
        code: 'core.forbidden',
        status: HttpStatus.FORBIDDEN,
        message: 'Choose the request plant.',
      });
    return { scope, plant };
  }

  workloadClock() {
    const { scope, plant } = this.workloadScope();
    return readIn(scope, () => this.db.transaction((tx) => workloadClock(tx, plant)));
  }

  async workload(input: unknown) {
    const { scope, plant } = this.workloadScope();
    const parsed = chunkInput
      .omit({ first: true })
      .extend({
        plantId: z.uuid().nullish(),
        bucket: z.enum(['shift', 'productionDay', 'isoWeek', 'month']),
      })
      .safeParse(input);
    if (!parsed.success)
      throw invalidInput(
        'planning.workload.invalid_input',
        'Choose a valid workload range, bucket and machines.',
      );
    const { from, to, plantId } = parsed.data;
    if (plantId && plantId.toLowerCase() !== plant.toLowerCase())
      throw new DomainError({
        code: 'core.forbidden',
        status: HttpStatus.FORBIDDEN,
        message: 'Choose the request plant.',
      });
    if (
      to <= from ||
      to.getTime() - from.getTime() > maxChunkMs ||
      from.getUTCFullYear() < 1 ||
      to.getUTCFullYear() > 9999
    )
      throw invalidInput(
        'planning.workload.invalid_range',
        'Choose a workload range of up to 93 days.',
      );
    if (parsed.data.equipmentIds?.length === 0) return [];
    return readIn(scope, () =>
      this.db.transaction((tx) => savedWorkload(tx, plant, parsed.data), 'repeatable read'),
    );
  }

  async chunk(input: z.input<typeof chunkInput>) {
    const scope = requestScope('planning.productionOrder:read');
    const plant = scope.plantId;
    const parsed = chunkInput.safeParse(input);
    if (!plant || !parsed.success || parsed.data.to <= parsed.data.from)
      throw invalidInput(
        'planning.timeline.invalid_range',
        'Choose a plant and a valid time range.',
      );
    const { from, to, equipmentIds, first } = parsed.data;
    if (to.getTime() - from.getTime() > maxChunkMs) throw oversized();
    if (equipmentIds?.length === 0) return [];
    return readIn(scope, () =>
      this.db.transaction(async (tx) => {
        let jobs = jobsAt(tx, plant)
          .where('setup_start_at', '<', sql<Date>`${to.toISOString()}::timestamptz`)
          .where('end_at', '>', sql<Date>`${from.toISOString()}::timestamptz`);
        if (equipmentIds) jobs = jobs.where('equipment_id', 'in', equipmentIds);
        const rows = await jobs
          .orderBy('setup_start_at')
          .orderBy('id')
          .limit(first + 1)
          .execute();
        if (rows.length > first) throw oversized();
        return rows;
      }),
    );
  }

  private selection(
    filter: JobFilter | 'unplaced',
    args: JobOrderArgs,
    except?: z.infer<typeof facetField>,
  ) {
    const { plantId, companyId } = requestScope('planning.productionOrder:read');
    const parsed = jobFilters.safeParse(filter === 'unplaced' ? { equipmentId: 'none' } : filter);
    if (!plantId || !parsed.success)
      throw invalidInput(
        'planning.job_order.invalid_filters',
        'Choose a plant and valid job order filters.',
      );
    const { productionOrderId, equipmentId, articleId, status, late } = parsed.data;
    const equipmentIds = parsed.data.equipmentIds ?? (equipmentId && [equipmentId]);
    const articleIds = parsed.data.articleIds ?? (articleId && [articleId]);
    const statuses = parsed.data.statuses ?? (status && [status]);
    const draft = parsed.data.withMyDraft ? draftScope() : undefined;
    if (articleIds || except === 'article') requestScope('core.article:read');
    if ((equipmentIds && filter !== 'unplaced') || except === 'equipment')
      requestScope('core.equipment:read');
    const orderBy: JobOrderArgs['orderBy'] = args.orderBy?.length
      ? args.orderBy
      : productionOrderId || filter === 'unplaced'
        ? [{ field: 'SEQUENCE' }]
        : [{ field: 'START' }];
    const directions = new Map(orderBy.map(({ field, direction }) => [field, direction]));
    const sortTiming =
      directions.has('DEADLINE') || directions.has('PLANNED_END') || directions.has('DELAY');
    // The list kit needs a non-null cursor key, even when crossing into unplaced jobs.
    const missing = (field: (typeof orderBy)[number]['field']) =>
      directions.get(field) === 'DESC' ? '-infinity' : 'infinity';
    const articles = args.search?.trim() ? searchablePlantArticles() : undefined;
    const filtered = (tx: Transaction<PlanningDatabase>) => {
      // Keep both correlated lookups on the order primary key. Before ANALYZE
      // the scope index can otherwise scan every plant order for each job.
      let jobs = jobsAt(tx, plantId, draft).select([
        'display_number',
        sql<string>`(select number from planning.production_order po where po.id=production_order_id and po.scope_id::text=${plantId})`.as(
          'order_number',
        ),
      ]);
      if (productionOrderId) jobs = jobs.where('production_order_id', '=', productionOrderId);
      if (except !== 'status') {
        if (statuses) jobs = jobs.where('status', 'in', statuses);
        else if (!productionOrderId)
          jobs = jobs.where('status', 'not in', ['finished', 'cancelled']);
      }
      if (articleIds && except !== 'article')
        jobs = jobs.where(sql<boolean>`production_order_id = any(array(
          select id from planning.production_order where scope_id=${plantId} and article_id=any(${articleIds}::uuid[])
        ))`);
      let placements = tx
        .selectFrom(jobs.as('placed'))
        .selectAll('placed')
        .select([
          sql<Date>`coalesce("setupStartAt", ${missing('START')}::timestamptz)`.as('start_key'),
          sql<Date>`coalesce("endAt", ${missing('END')}::timestamptz)`.as('end_key'),
        ]);
      if (equipmentIds && except !== 'equipment') {
        const ids = equipmentIds.filter((id) => id !== 'none');
        placements = placements.where((eb) =>
          eb.or([
            ...(ids.length ? [eb('equipmentId', 'in', ids)] : []),
            ...(equipmentIds.includes('none') ? [eb('equipmentId', 'is', null)] : []),
          ]),
        );
      }
      // Missing or unreadable articles must still allow job and order matches.
      if (!articles)
        return placements.select([
          sql<null>`null::text`.as('article_code'),
          sql<null>`null::text`.as('article_name'),
        ]);
      return placements
        .leftJoin(articles.as('article'), (join) =>
          join.on(sql<boolean>`article.id = (
            select po.article_id from planning.production_order po
            where po.id=placed."productionOrderId" and po.scope_id::text=${plantId}
          )`),
        )
        .select(['article.code as article_code', 'article.name as article_name']);
    };
    return { filtered, plantId, companyId, late, orderBy, directions, sortTiming, missing };
  }

  facets(requests: readonly JobFacetRequest[]) {
    return this.db.transaction(async (tx) => {
      const cache: OrderTimingCache = { byId: new Map() };
      const results = [];
      // Check each field's own candidate limit, sharing only saved order facts.
      for (const request of requests) {
        try {
          results.push(await this.countFacet(tx, cache, request));
        } catch (error) {
          // A loader error rejects only this alias. Database failures still abort the snapshot.
          if (
            error instanceof DomainError &&
            (error.code === 'planning.job_order.invalid_facet' ||
              error.code === 'planning.job_order.invalid_filters' ||
              error.code === 'core.forbidden' ||
              error.code === 'core.list.bad_argument')
          ) {
            results.push(error);
          } else throw error;
        }
      }
      return results;
    }, 'repeatable read');
  }

  private async countFacet(
    tx: Transaction<PlanningDatabase>,
    cache: OrderTimingCache,
    { filter, field, search }: JobFacetRequest,
  ) {
    const parsed = facetField.safeParse(field);
    if (!parsed.success)
      throw invalidInput('planning.job_order.invalid_facet', 'Choose a job filter.', 'field');
    const { filtered, plantId, companyId, late } = this.selection(filter, { search }, parsed.data);
    const snapshot = tx.$extendTables<Derived>();
    const listed = jobOrderList.listed(
      (t: Transaction<PlanningDatabase & Derived>) =>
        t.selectFrom(filtered(t).as('jobs')).selectAll(),
      { search },
    );
    let matches = listed(snapshot);
    if (late != null) {
      const candidates = matches.clearSelect().distinct().select('productionOrderId').$asScalar();
      // Omitting the menu's own selections may exceed the limit even when the page fits.
      const orders = await orderTimings(tx, { plantId, companyId }, candidates, late, cache).catch(
        (error) => {
          if (error instanceof DomainError && error.code === 'planning.job_order_limit')
            return null;
          throw error;
        },
      );
      if (orders === null) return null;
      matches = matches.where(
        sql<boolean>`"productionOrderId" = any(${orders.timings.map((o) => o.id)}::uuid[])`,
      );
    }
    // Use the order primary key for the correlated lookup. Before ANALYZE
    // a scope index scan can visit every plant order for each job.
    const key =
      field === 'equipment'
        ? sql`coalesce("equipmentId"::text,'none')`
        : field === 'status'
          ? sql`status`
          : sql`(select po.article_id::text from planning.production_order po where po.id=j."productionOrderId" and po.scope_id::text=${plantId})`;
    const { rows } = await sql<{
      value: string;
      count: number;
    }>`select ${key} as value,count(*)::int as count from (${matches}) j group by 1 order by 1`.execute(
      tx,
    );
    return rows;
  }

  list(filter: JobFilter | 'unplaced', args: JobOrderArgs) {
    const { filtered, plantId, companyId, late, orderBy, directions, sortTiming, missing } =
      this.selection(filter, args);
    const db: ScopedDatabase<PlanningDatabase & Derived> = {
      transaction: (fn) => this.db.transaction((tx) => fn(tx.$extendTables<Derived>())),
    };
    const machines = directions.has('EQUIPMENT') ? planningMachineCodes() : undefined;
    const zone = directions.has('START_DAY') ? planningTimeZone() : undefined;
    const primary = orderBy[0]?.field;
    const partition =
      primary === 'EQUIPMENT'
        ? sql`machine_key`
        : primary === 'START_DAY'
          ? sql`day_key`
          : undefined;
    const base = (tx: Transaction<PlanningDatabase & Derived>) =>
      tx.selectFrom(filtered(tx).as('jobs')).selectAll();
    const listed = jobOrderList.listed(base, args);
    // Apply search and saved lateness inside the window, and the cursor outside it.
    const query = (tx: Transaction<PlanningDatabase & Derived>, ids?: string[]) => {
      let matches = listed(tx);
      if (ids) matches = matches.where(sql<boolean>`"productionOrderId" = any(${ids}::uuid[])`);
      if (!machines && !zone) return matches;
      const local = matches.select(
        (zone ? sql<string>`coalesce(${zone}, 'UTC')` : sql`null`).as('startDayTimeZone'),
      );
      const placed = tx.selectFrom(local.as('placed')).selectAll('placed');
      const keyed = (
        machines
          ? placed
              .leftJoin(machines.as('machines'), 'machine_id', 'placed.equipmentId')
              .select(
                sql<string>`coalesce('0' || machine_code, ${directions.get('EQUIPMENT') === 'DESC' ? '-' : '1'})`.as(
                  'machine_key',
                ),
              )
          : placed
      ).select(
        zone
          ? sql<string>`coalesce('0' || to_char("setupStartAt" at time zone "startDayTimeZone", 'YYYY-MM-DD'), ${directions.get('START_DAY') === 'DESC' ? '-' : '1'})`.as(
              'day_key',
            )
          : sql`null`.as('day_key'),
      );
      const counted = tx
        .selectFrom(keyed.as('keyed'))
        .selectAll()
        .select(
          (partition ? sql<number>`count(*) over (partition by ${partition})::int` : sql`null`).as(
            'groupCount',
          ),
        );
      return tx.selectFrom(counted.as('jobs')).selectAll();
    };
    const column = orderBy.at(-1)?.field;
    const breakTies =
      (orderBy.length === 1 || (partition && orderBy.length === 2)) &&
      (column === 'START' || column === 'END' || column === 'EQUIPMENT' || sortTiming);
    const paging: JobOrderArgs = {
      ...args,
      search: null,
      orderBy: breakTies ? [...orderBy, { field: 'NUMBER' }] : orderBy,
    };
    if (late == null && !sortTiming) return jobOrderList.page(db, query, paging);

    return this.db.transaction(async (tx) => {
      const snapshot = tx.$extendTables<Derived>();
      // Resolve matching orders once. A semi-join can otherwise repeat the job
      // search and draft lookup for every order before Postgres has statistics.
      const candidates = listed(snapshot)
        .clearSelect()
        .distinct()
        .select('productionOrderId')
        .$asScalar();
      const { timings: ordersWithTiming, rules } = await orderTimings(
        tx,
        { plantId, companyId },
        candidates,
        late,
      );
      const ids = ordersWithTiming.map(({ id }) => id);
      // The kit normally opens another transaction for totalCount. Keep both reads
      // on the snapshot that supplied the deadlines and complete order ends.
      const same: ScopedDatabase<PlanningDatabase & Derived> = {
        transaction: (fn) => fn(snapshot),
      };
      // Join one row per order so the kit can seek on the same keys it sorts.
      const timed = (t: Transaction<PlanningDatabase & Derived>) =>
        query(t, late == null ? undefined : ids).innerJoin(
          sql<Derived['timing']>`(select * from unnest(
              ${ids}::uuid[],
              ${ordersWithTiming.map((o) => o.deadlineAt?.toISOString() ?? missing('DEADLINE'))}::timestamptz[],
              ${ordersWithTiming.map((o) => o.plannedEndAt?.toISOString() ?? missing('PLANNED_END'))}::timestamptz[],
              ${ordersWithTiming.map((o) => o.delayS ?? missing('DELAY'))}::numeric[]
            ) as k(order_id, deadline_key, planned_end_key, delay_key))`.as('timing'),
          'timing.order_id',
          'jobs.productionOrderId',
        );
      const page = sortTiming
        ? await jobOrderList.page(same, timed, paging)
        : await jobOrderList.page(same, (t) => query(t, ids), paging);
      const count = await page.count();
      // The order resolver runs after this transaction commits. Carry the matching
      // records on these edges only, so another page or alias has its own snapshot.
      const visible = [...new Set(page.edges.map((edge) => edge.node.productionOrderId))];
      if (!visible.length) return { ...page, count: async () => count };
      const orders = await tx
        .selectFrom('planning.production_order')
        .select(recordColumns)
        .where('scope_id', '=', plantId)
        .where('id', 'in', visible)
        .execute();
      const facts = await lateFactsForOrders(tx, { plantId, companyId }, visible, rules);
      const byId = new Map(visible.map((id, i) => [id, facts[i]]));
      const saved = new Map(
        orders.map((order) => [order.id, { ...order, savedFacts: byId.get(order.id) }]),
      );
      return {
        ...page,
        edges: page.edges.map((edge) => ({
          ...edge,
          node: { ...edge.node, savedOrder: saved.get(edge.node.productionOrderId) },
        })),
        count: async () => count,
      };
    }, 'repeatable read');
  }
}
type Derived = {
  jobs: InferResult<ReturnType<ReturnType<JobOrderService['selection']>['filtered']>>[number];
  timing: { order_id: string; deadline_key: Date; planned_end_key: Date; delay_key: string };
};
