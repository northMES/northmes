// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useQuery } from '@apollo/client/react';
import {
  formatDuration,
  formatPlantDateTime,
  formatPlantTime,
  type PlantPresentation,
} from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { type ReactNode, useEffect } from 'react';
import { announce } from '../../../../ui/lib/announce.ts';
import { isBrowserZone } from '../../../../ui/lib/browser-zone.ts';
import { hasErrorCode } from '../../../../ui/lib/graphql-errors.ts';
import { Button } from '../../../../ui/primitives/button.tsx';
import type { GanttSnapshot, OrderAnalysis } from '../../gantt-data.ts';
import { OperationFacts } from './operation-facts.tsx';
import {
  PlantOperationFacts,
  type PlantOperationFactsQuery,
} from './plant-operation-facts.graphql.ts';

/** Read the complete saved comparison when the row opens. The page may be older. */
export function SavedLateFacts({
  orderNumber,
  zone,
  job,
  orderId,
  jobId,
  id,
}: {
  readonly orderNumber: string;
  readonly zone: string;
  readonly job: string;
  readonly orderId: string;
  readonly jobId: string;
  readonly id: string;
}) {
  const { data, loading, error, refetch } = useQuery(PlantOperationFacts, {
    variables: { id: orderId },
    fetchPolicy: 'no-cache',
  });
  const details = data?.planningOrderLateDetails;
  const message = loading
    ? 'Loading operation times…'
    : hasErrorCode(error, 'planning.job_order_limit')
      ? 'Late facts unavailable. This order exceeds the 100-job limit.'
      : error || !details
        ? 'Operation details unavailable. Select Refresh to try again.'
        : null;
  useEffect(() => {
    announce(`${job}: ${message ?? 'Late facts refreshed.'}`);
  }, [job, message]);
  return (
    <section id={id} aria-label={`Late facts for ${job}`} className="grid gap-1.5 text-data">
      <div className="flex flex-wrap items-center gap-2">
        <span>Saved snapshot. Refresh to see later changes.</span>
        <Button
          variant="link"
          aria-label={`Refresh late facts for ${job}`}
          aria-disabled={loading}
          onClick={() => {
            if (!loading)
              void refetch().catch(() => {
                // The query error appears below.
              });
          }}
        >
          Refresh
        </Button>
      </div>
      {message || !details ? (
        <p>{message}</p>
      ) : (
        <SavedComparison details={details} zone={zone} orderNumber={orderNumber} jobId={jobId} />
      )}
    </section>
  );
}

function SavedComparison({
  details,
  zone,
  orderNumber,
  jobId,
}: {
  readonly details: NonNullable<PlantOperationFactsQuery['planningOrderLateDetails']>;
  readonly zone: string;
  readonly orderNumber: string;
  readonly jobId: string;
}) {
  const { facts } = details;
  const formats = { ...usePresentation(), timeZone: zone };
  const local = isBrowserZone(zone);
  const at = (instant: string) =>
    formatPlantDateTime(instant, formats, { zoneName: local ? 'auto' : 'always' });
  const rule =
    facts.deadlineRule === 'explicit'
      ? 'Time on the order'
      : facts.deadlineRule === 'endOfShift'
        ? 'End of shift'
        : facts.deadlineRule === 'startOfDay'
          ? 'Start of day'
          : 'Unknown';
  const delay =
    facts.delayS == null
      ? null
      : facts.delayS > 0 && facts.delayS < 1
        ? 'less than 1 second'
        : formatDuration(facts.delayS);
  return (
    <>
      <p className="font-semibold">
        Order {orderNumber}{' '}
        {delay === null
          ? 'has an unknown delay'
          : facts.delayS === 0
            ? 'is no longer late'
            : `is late by ${delay}`}
      </p>
      <dl className="grid max-w-3xl grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
        <Fact label="Deadline rule">{rule}</Fact>
        <Fact label="Deadline">{facts.deadlineAt ? at(facts.deadlineAt) : 'Unknown'}</Fact>
        <Fact label="Planned end">{facts.plannedEndAt ? at(facts.plannedEndAt) : 'Unknown'}</Fact>
        <Fact label="Delay">{delay === null ? 'Unknown' : `${delay} elapsed`}</Fact>
        <Fact label="As of">
          {formatPlantDateTime(facts.asOf, formats)} ({zone}), saved plan
        </Fact>
        <Fact label="Forward scheduling fallback">
          {facts.forwardFallback == null ? 'Unknown' : facts.forwardFallback ? 'Yes' : 'No'}
        </Fact>
      </dl>
      <OperationFacts details={details} jobId={jobId} />
    </>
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
export function deadlineRuleText(
  settings: GanttSnapshot['settings'],
  formats?: PlantPresentation,
): string {
  if (settings.deadlineRule !== 'endOfShift') {
    return 'Start of day, the production day start on the deadline date';
  }
  const end = settings.shiftEndForDeadline;
  return `End of shift, ${formats ? formatPlantTime(end, formats) : end} on the deadline date`;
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
  formats,
  at,
  orderNumber,
  deadlineMs,
  analysis,
}: {
  readonly snapshot: GanttSnapshot;
  readonly formats: PlantPresentation;
  readonly at: (instant: number) => string;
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
        <Fact label="Deadline rule">{deadlineRuleText(snapshot.settings, formats)}</Fact>
        <Fact label="Deadline">{at(deadlineMs)}</Fact>
        {analysis.plannedEndMs !== undefined && (
          <Fact label="Planned end">{at(analysis.plannedEndMs)}</Fact>
        )}
        <Fact label="Delay">
          {formatDuration(-analysis.slackElapsedS)} elapsed
          {analysis.lateByWorking !== undefined &&
            `, ${formatDuration(analysis.lateByWorking.seconds)} of working time on ${machineName(analysis.lateByWorking.equipment)}`}
        </Fact>
        <Fact label="As of">
          {formatPlantDateTime(snapshot.nowMs, formats)} ({timeZone}), committed plan
        </Fact>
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
