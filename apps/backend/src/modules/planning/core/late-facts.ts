// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { resolvePlanningSettings } from '@northmes/planning-contracts';
import { resolveLocalDateTime, shiftsOn } from '@northmes/planning-domain';
import { DomainError } from '@northmes/sdk/errors';
import { type Expression, sql, type Transaction } from 'kysely';
import { Temporal } from 'temporal-polyfill';
import { deadlineClock, type SettingsDatabase } from '../../core/public-api.ts';
import type { PlanningDatabase } from '../infrastructure/database.ts';
import { loadSettings } from './settings.service.ts';

type Clock = Awaited<ReturnType<typeof deadlineClock>>;
type DeadlineRule = 'startOfDay' | 'endOfShift';

function resolveDeadline(
  clock: Clock,
  rule: DeadlineRule,
  date: string | null,
  time: string | null,
) {
  const { calendar, timeZone } = clock;
  if (!date || !timeZone) return null;
  if (time || rule === 'startOfDay')
    return new Date(resolveLocalDateTime(timeZone, `${date}T${time ?? '00:00'}`));
  if (!calendar) return null;
  const day = Temporal.PlainDate.from(date);
  const ends = shiftsOn(calendar, day).map((shift) => {
    const end = shift.end <= shift.start ? day.add({ days: 1 }) : day;
    return resolveLocalDateTime(timeZone, `${end.toString()}T${shift.end}`);
  });
  return ends.length ? new Date(Math.max(...ends)) : null;
}

type Scope = { plantId: string; companyId: string };

export async function deadlines(tx: Transaction<PlanningDatabase>, scope: Scope) {
  const { company, plant } = await loadSettings(
    tx as unknown as Transaction<SettingsDatabase>,
    scope,
  );
  const {
    values: { deadlineRule },
  } = resolvePlanningSettings(company.overrides, plant.overrides);
  const clock = await deadlineClock(tx, scope.plantId, deadlineRule === 'endOfShift');
  // Keep the cache on this plant's snapshot. A closed day resolves to null,
  // and explicit midnight is distinct from a date that uses the shift end.
  const resolved = new Map<string, Date | null>();
  function resolve(date: string | null, time: string | null) {
    if (!date) return null;
    const key = `${date}T${time ?? ''}`;
    const cached = resolved.get(key);
    if (cached !== undefined) return cached;
    const value = resolveDeadline(clock, deadlineRule, date, time);
    resolved.set(key, value);
    return value;
  }
  return { clock, deadlineRule, resolve };
}

// MAX alone would make a partially placed order look complete.
const plannedEnd =
  sql<Date | null>`case when bool_and(j.end_at is not null) filter (where j.status is distinct from 'cancelled')
  then max(j.end_at) filter (where j.status <> 'cancelled') end`.as('plannedEndAt');

function orderDeadlines(tx: Transaction<PlanningDatabase>, plantId: string) {
  return tx
    .selectFrom('planning.production_order as po')
    .where('po.scope_id', '=', plantId)
    .select([
      'po.id',
      sql<string | null>`to_char(po.deadline_date,'YYYY-MM-DD')`.as('date'),
      sql<string | null>`to_char(po.deadline_time,'HH24:MI')`.as('time'),
    ]);
}

function timing(deadlineAt: Date | null, plannedEndAt: Date | null) {
  const slackS =
    deadlineAt && plannedEndAt ? (deadlineAt.getTime() - plannedEndAt.getTime()) / 1000 : null;
  return {
    deadlineAt,
    plannedEndAt,
    slackS,
    late: slackS === null ? null : slackS < 0,
    delayS: slackS === null ? null : Math.max(0, -slackS),
  };
}

/** Shared only by menus in the same repeatable-read transaction. */
export type OrderTimingCache = {
  byId: Map<string, ReturnType<typeof timing>>;
  rules?: Awaited<ReturnType<typeof deadlines>>;
};

/** Only the order totals cross the database boundary, regardless of jobs per order. */
export async function orderTimings(
  tx: Transaction<PlanningDatabase>,
  scope: Scope,
  ids: Expression<string>,
  late: boolean | null | undefined,
  cache: OrderTimingCache = { byId: new Map() },
) {
  // Bound the matching orders before reading their complete schedules. Joining
  // both at once can rescan the plant for each match before autoanalyze.
  const orders = await orderDeadlines(tx, scope.plantId)
    .where(sql<boolean>`po.id = any(array(${ids})::uuid[])`)
    .$if(late != null, (q) => q.where('po.deadline_date', 'is not', null))
    .limit(5001)
    .execute();
  if (orders.length > 5000)
    throw new DomainError({
      code: 'planning.job_order_limit',
      status: HttpStatus.BAD_REQUEST,
      message: 'Narrow the job list to 5,000 production orders or fewer.',
    });
  const missing = orders.filter((order) => !cache.byId.has(order.id));
  if (missing.length) {
    const ends = await tx
      .selectFrom('planning.production_order_operation as op')
      .leftJoin('planning.job_order as j', 'j.production_order_operation_id', 'op.id')
      .where('op.scope_id', '=', scope.plantId)
      .where(sql<boolean>`op.production_order_id = any(${missing.map(({ id }) => id)}::uuid[])`)
      .groupBy('op.production_order_id')
      .select(['op.production_order_id', plannedEnd])
      .execute();
    const byOrder = new Map(ends.map((row) => [row.production_order_id, row.plannedEndAt]));
    cache.rules ??= await deadlines(tx, scope);
    for (const { id, date, time } of missing) {
      cache.byId.set(id, timing(cache.rules.resolve(date, time), byOrder.get(id) ?? null));
    }
  }
  const timings = orders.flatMap(({ id }) => {
    const facts = cache.byId.get(id);
    return facts && (late == null || facts.late === late) ? [{ id, ...facts }] : [];
  });
  return { timings, rules: cache.rules };
}

/** Evaluate whole orders, including jobs outside the requested time chunk. */
export async function lateFactsForOrders(
  tx: Transaction<PlanningDatabase>,
  scope: Scope,
  ids: readonly string[],
  rules?: Awaited<ReturnType<typeof deadlines>>,
) {
  const { clock, deadlineRule, resolve } = rules ?? (await deadlines(tx, scope));
  const orders = await orderDeadlines(tx, scope.plantId)
    .leftJoin('planning.production_order_operation as op', 'op.production_order_id', 'po.id')
    .leftJoin('planning.job_order as j', 'j.production_order_operation_id', 'op.id')
    .groupBy('po.id')
    .where('po.id', 'in', ids)
    .select([
      plannedEnd,
      sql<boolean>`exists (select 1 from planning.soft_lock l
        where l.production_order_id=po.id and l.scope_id=po.scope_id and l.expires_at>${clock.asOf.toISOString()})`.as(
        'softLocked',
      ),
      sql<string[]>`coalesce(array_agg(j.id order by op.sequence,j.id)
        filter (where j.status in ('active','paused','finished')), '{}')`.as('fixedJobOrderIds'),
      sql<string[]>`coalesce(array_agg(j.id order by op.sequence,j.id)
        filter (where op.is_locked and j.status <> 'cancelled'), '{}')`.as('hardLockedJobOrderIds'),
      sql<{ sequence: number; plannedRunS: number | null }[]>`coalesce(jsonb_agg(
        jsonb_build_object('sequence',op.sequence,'plannedRunS',j.planned_run_s)
        order by op.sequence) filter (where op.id is not null and j.status is distinct from 'cancelled'), '[]')`.as(
        'jobs',
      ),
    ])
    .execute();
  const facts = new Map(
    orders.map(({ id, date, time, plannedEndAt, jobs, ...locks }) => {
      const deadlineAt = resolve(date, time);
      return [
        id,
        {
          productionOrderId: id,
          ...locks,
          operationTimes: Array.from(
            Map.groupBy(jobs, (job) => job.sequence),
            ([sequence, rows]) => ({
              sequence,
              plannedRunS: rows.reduce<number | null>(
                (sum, row) =>
                  sum === null || row.plannedRunS === null ? null : sum + row.plannedRunS,
                0,
              ),
            }),
          ),
          asOf: clock.asOf,
          deadlineRule: time ? 'explicit' : deadlineRule,
          ...timing(deadlineAt, plannedEndAt),
          // Only manual placements exist today. A missing plan has no fallback result.
          forwardFallback: plannedEndAt ? false : null,
        },
      ] as const;
    }),
  );
  return ids.map((id) => facts.get(id) ?? null);
}
