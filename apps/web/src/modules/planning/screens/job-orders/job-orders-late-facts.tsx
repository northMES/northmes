// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatDuration,
  formatPlantDate,
  formatPlantDateTime,
  formatPlantTime,
} from '@northmes/contracts/format';
import type { ReactNode } from 'react';
import type { GanttSnapshot, OrderAnalysis } from '../../gantt-data.ts';
import { plantDateOf } from '../../timeline/time-scale.ts';
import type { PlantJobPageQuery } from './plant-jobs.graphql.ts';

type SavedOrder = NonNullable<
  PlantJobPageQuery['planningJobOrders']['edges'][number]['node']['productionOrder']
>;

/** The comparison the server used for Late only, independent of any proposed move. */
export function SavedLateFacts({
  order,
  zone,
  job,
  id,
}: {
  readonly order: SavedOrder;
  readonly zone: string;
  readonly job: string;
  readonly id: string;
}) {
  const facts = order.lateFacts;
  if (!facts?.delayS || !facts.deadlineAt || !facts.plannedEndAt) return null;
  const at = (instant: string) => {
    const ms = Date.parse(instant);
    const year = plantDateOf(ms, zone).slice(0, 4);
    return `${formatPlantDate(ms, zone)} ${year} ${formatPlantTime(ms, zone)}`;
  };
  const rule =
    facts.deadlineRule === 'explicit'
      ? 'Time on the order'
      : facts.deadlineRule === 'endOfShift'
        ? 'End of shift'
        : facts.deadlineRule === 'startOfDay'
          ? 'Start of day'
          : 'Unknown';
  const delay = facts.delayS < 1 ? 'less than 1 second' : formatDuration(facts.delayS);
  return (
    <section id={id} aria-label={`Late facts for ${job}`} className="grid gap-1.5 text-data">
      <p className="font-semibold">
        Order {order.number} is late by {delay}
      </p>
      <dl className="grid max-w-3xl grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
        <Fact label="Deadline rule">{rule}</Fact>
        <Fact label="Deadline">{at(facts.deadlineAt)}</Fact>
        <Fact label="Planned end">{at(facts.plannedEndAt)}</Fact>
        <Fact label="Delay">{delay} elapsed</Fact>
        <Fact label="As of">
          {at(facts.asOf)} ({zone}), saved plan
        </Fact>
        <Fact label="Forward scheduling fallback">
          {facts.forwardFallback == null ? 'Unknown' : facts.forwardFallback ? 'Yes' : 'No'}
        </Fact>
      </dl>
    </section>
  );
}

/** A label and its value in the facts grid. */
function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-mono text-xs">{children}</dd>
    </>
  );
}

/** The deadline rule in words: "End of shift, 15:00 on the deadline date". */
export function deadlineRuleText(settings: GanttSnapshot['settings']): string {
  return settings.deadlineRule === 'endOfShift'
    ? `End of shift, ${settings.shiftEndForDeadline} on the deadline date`
    : 'Start of day, the production day start on the deadline date';
}

/**
 * The late-order facts of a row (plan 07, the late-order facts the job order table view returns;
 * D3 TA1): the deadline rule in use, the deadline, the planned end, the delay as elapsed and
 * working time, the instant the plan was analysed at, and the row of the critical chain that waits
 * on another order, where the chain names one. The forward fallback of plan() is not in the
 * fixture's analysis, so the facts leave it out.
 */
export function JobOrderLateFacts({
  snapshot,
  orderNumber,
  deadlineMs,
  analysis,
}: {
  readonly snapshot: GanttSnapshot;
  readonly orderNumber: string;
  readonly deadlineMs: number;
  readonly analysis: OrderAnalysis & { readonly slackElapsedS: number };
}) {
  const { timeZone } = snapshot.plant;
  const machineName = (code: string) =>
    snapshot.equipment.find((machine) => machine.code === code)?.name ?? code;
  const waiting = analysis.chain?.rows.find(
    (row) => row.binding.kind === 'machine' && row.waitWorkingS > 0,
  );
  return (
    <div className="grid gap-1.5 text-data">
      <p className="font-semibold">
        Order {orderNumber} is late by {formatDuration(-analysis.slackElapsedS)}
      </p>
      <dl className="grid max-w-3xl grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
        <Fact label="Deadline rule">{deadlineRuleText(snapshot.settings)}</Fact>
        <Fact label="Deadline">{formatPlantDateTime(deadlineMs, timeZone)}</Fact>
        {analysis.plannedEndMs !== undefined && (
          <Fact label="Planned end">{formatPlantDateTime(analysis.plannedEndMs, timeZone)}</Fact>
        )}
        <Fact label="Delay">
          {formatDuration(-analysis.slackElapsedS)} elapsed
          {analysis.lateByWorking !== undefined &&
            `, ${formatDuration(analysis.lateByWorking.seconds)} of working time on ${machineName(analysis.lateByWorking.equipment)}`}
        </Fact>
        <Fact label="As of">{formatPlantDateTime(snapshot.nowMs, timeZone)}, committed plan</Fact>
        {waiting !== undefined && (
          <Fact label="Waits for">
            {waiting.row} waits {formatDuration(waiting.waitWorkingS)} for{' '}
            {waiting.binding.boundBy ?? '?'}
            {waiting.binding.equipment !== undefined &&
              ` on ${machineName(waiting.binding.equipment)}`}
          </Fact>
        )}
      </dl>
    </div>
  );
}
