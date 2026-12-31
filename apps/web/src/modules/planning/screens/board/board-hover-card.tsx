// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatDuration, formatPlantDateTime, type Presentation } from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { shownFields } from '../../board-fields.ts';
import { BoardArticle } from '../../components/board-article/index.ts';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { reservationText } from '../../reservation-text.ts';
import type { HoverField } from '../gantt/gantt-hover-card.tsx';
import { type JobOrderRow, quantityText, statusLabel } from '../gantt/gantt-rows.ts';
import type { BoardBlockState } from './board-block-states.ts';

/** The badge words of a state in the hover card and in Details (design D3, Badge). */
export function stateBadge(state: BoardBlockState): string {
  switch (state.kind) {
    case 'locked':
      return 'Locked';
    case 'held':
      return 'Being edited by another planner';
    case 'draft':
      return 'In my draft, not saved';
    case 'started':
      return 'Started';
    case 'overdue':
      return 'Overdue';
    default:
      return state.text.charAt(0).toUpperCase() + state.text.slice(1);
  }
}

/**
 * The hover fields of a board block, in the order of design D3 (IN1): the operation, the article,
 * the quantity, setup start, run start and end, the planned setup and run, the machine, the
 * order's deadline and late-by, the status and who holds the soft lock. Every field is also in
 * Details (plan 07, Announcements and live updates).
 */
export function boardHoverFields(
  row: JobOrderRow,
  snapshot: GanttSnapshot,
  machine: string,
  formats: Presentation,
  hoverIds?: readonly string[],
): HoverField[] {
  const { jobOrder, operation, order } = row;
  const timeZone = snapshot.plant.timeZone;
  const reservation = {
    id: 'board:softLock',
    label: 'Soft lock',
    value:
      jobOrder.held || jobOrder.reservedByMe
        ? reservationText(jobOrder, timeZone, formats)
        : 'Nobody',
  };
  if (hoverIds !== undefined) {
    const fields: HoverField[] = shownFields(hoverIds, row, snapshot, () => machine);
    if (jobOrder.held || jobOrder.reservedByMe) fields.push(reservation);
    return fields;
  }
  const at = (ms: number) => formatPlantDateTime(ms, timeZone);
  const analysis = snapshot.analysis.orders[order.id];
  const fields: HoverField[] = [
    { id: 'operation', label: 'Operation', value: `${operation.sequence}, ${operation.name}` },
    { id: 'article', label: 'Article', value: order.article },
    { id: 'quantity', label: 'Quantity', value: quantityText(jobOrder) },
  ];
  if (jobOrder.placement !== undefined) {
    fields.push(
      { id: 'setupStart', label: 'Setup start', value: at(jobOrder.placement.setupStartMs) },
      { id: 'runStart', label: 'Run start', value: at(jobOrder.placement.runStartMs) },
      { id: 'end', label: 'End', value: at(jobOrder.placement.endMs) },
    );
  }
  fields.push(
    {
      id: 'setupAndRun',
      label: 'Planned',
      value: `Setup ${formatDuration(jobOrder.plannedSetupS)}, run ${formatDuration(jobOrder.plannedRunS)}`,
    },
    { id: 'machine', label: 'Machine', value: machine },
    {
      id: 'orderDeadline',
      label: 'Order deadline',
      value: order.deadlineMs === undefined ? 'Unknown' : at(order.deadlineMs),
    },
    {
      id: 'lateBy',
      label: 'Late by',
      value:
        analysis?.slackElapsedS === undefined
          ? 'Unknown'
          : analysis?.late
            ? formatDuration(-analysis.slackElapsedS)
            : 'Not late',
    },
    { id: 'status', label: 'Status', value: statusLabel(jobOrder.status) },
    reservation,
  );
  return fields;
}

/**
 * The hover card of a board block (design D3, IN1): the job number and article, the state badges
 * and the hover fields. It is drawn for sighted users only; the block's name carries the times and
 * every state, and Details every field.
 */
export function BoardHoverCard({
  row,
  snapshot,
  machine,
  states,
  hoverIds,
}: {
  readonly hoverIds: readonly string[] | undefined;
  readonly row: JobOrderRow;
  readonly snapshot: GanttSnapshot;
  readonly machine: string;
  readonly states: readonly BoardBlockState[];
}) {
  const formats = usePresentation();
  const fields = boardHoverFields(row, snapshot, machine, formats, hoverIds);
  return (
    <div className="grid w-72 gap-1.5 text-data">
      <p className="min-w-0 wrap-anywhere font-mono text-sm font-semibold">
        {row.jobOrder.displayNumber} <BoardArticle order={row.order} />
      </p>
      {states.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {states.map((state) => (
            <li
              key={state.kind + state.text}
              className="rounded-full border border-current px-1.5 text-xs"
            >
              {stateBadge(state)}
            </li>
          ))}
        </ul>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {fields.map((field) => (
          <div key={field.id} className="contents">
            <dt className="opacity-80">{field.label}</dt>
            <dd className="min-w-0 wrap-anywhere font-mono text-xs">
              {field.id === 'article' ? <BoardArticle order={row.order} /> : field.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
