// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatDuration } from '@northmes/contracts/format';
import type { PlantOperationFactsQuery } from './plant-operation-facts.graphql.ts';

function duration(seconds: number | null | undefined) {
  if (seconds == null) return 'Unknown';
  return seconds > 0 && seconds < 1 ? 'less than 1 second' : formatDuration(seconds);
}

const conflicts = new Map([
  ['FROZEN', 'Frozen window'],
  ['PAST', 'Start in the past'],
  ['OVERLAP', 'Overlap'],
  ['PRECEDENCE', 'Operation sequence'],
]);

export function OperationFacts({
  details,
  jobId,
}: {
  readonly details: NonNullable<PlantOperationFactsQuery['planningOrderLateDetails']>;
  readonly jobId: string;
}) {
  const { facts, operations: operationTimes } = details;
  const { fixedJobOrderIds, hardLockedJobOrderIds, softLocked, confirmedConflictKinds } = facts;
  return (
    <>
      <p className="font-semibold">Working time by operation</p>
      {operationTimes.length ? (
        <ul>
          {operationTimes.map(({ sequence, waitWorkingS, plannedRunS }) => (
            <li key={sequence}>
              Operation {sequence}: wait {duration(waitWorkingS)}, run time {duration(plannedRunS)}
            </li>
          ))}
        </ul>
      ) : (
        <p>Operation times: Unknown</p>
      )}
      <p>
        Fixed jobs: {fixedJobOrderIds.length}
        {fixedJobOrderIds.includes(jobId) && ' (including this job)'}
      </p>
      <p>
        Hard-locked jobs: {hardLockedJobOrderIds.length}
        {hardLockedJobOrderIds.length > 0 &&
          (hardLockedJobOrderIds.includes(jobId)
            ? ' (including this job)'
            : ' (excluding this job)')}
      </p>
      <p>Planner reservation: {softLocked ? 'Yes' : 'No'}</p>
      <p>
        Confirmed at save:{' '}
        {confirmedConflictKinds.map((kind) => conflicts.get(kind) ?? kind).join(', ') || 'None'}
      </p>
    </>
  );
}
