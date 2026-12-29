// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import type { GanttEquipment, GanttSnapshot } from '../../gantt-data.ts';
import { isNotPlaced } from '../../gantt-loaded.ts';
import { rowShading, type ShadedWindow } from '../../timeline/availability-shading.ts';
import type { TimeRange } from '../../timeline/time-scale.ts';
import {
  buildGanttRows,
  type JobOrderRow,
  jobOrderRowsOf,
  summarySpan,
} from '../gantt/gantt-rows.ts';

/** A machine row of the board: the machine and its job orders in the range, in time order. */
export interface BoardMachine {
  readonly equipment: GanttEquipment;
  readonly blocks: readonly JobOrderRow[];
  /** The machine's closed time inside the range, from its availability (ADR 0025). */
  readonly closed: readonly ShadedWindow[];
}

/** An equipment group band and its machine rows (plan 07, Planning board in release 1). */
export interface BoardGroup {
  readonly code: string;
  readonly name: string;
  /** The group color, a palette token name such as palette-3, when the group has one. */
  readonly color?: string;
  readonly machines: readonly BoardMachine[];
}

/** What the board draws of a snapshot over a range: the groups, and the rows without a span or a machine (gantt-data.ts). */
export interface BoardModel {
  readonly groups: readonly BoardGroup[];
  readonly notPlaced: readonly JobOrderRow[];
}

/** Job order rows by setup start, then by id, so a machine row reads left to right. */
function byStart(a: JobOrderRow, b: JobOrderRow): number {
  const aStart = a.jobOrder.placement?.setupStartMs ?? 0;
  const bStart = b.jobOrder.placement?.setupStartMs ?? 0;
  if (aStart !== bStart) return aStart - bStart;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The board of a snapshot over a range (plan 07, Planning board in release 1; design D3): the
 * plannable machines grouped by equipment group in the snapshot's order, each with the job orders
 * whose span touches the range in time order and its closed time from the machine's availability,
 * so a machine deviation shades only its own row. Retired machines keep their saved blocks.
 */
export function boardModelOf(snapshot: GanttSnapshot, range: TimeRange): BoardModel {
  const rows = buildGanttRows(snapshot).flatMap((row) => jobOrderRowsOf(row));
  const closedOf = rowShading(snapshot.calendar, snapshot.plant.timeZone, range);
  const machineOf = (equipment: GanttEquipment): BoardMachine => {
    return {
      equipment,
      blocks: rows
        .filter((row) => {
          const placement = row.jobOrder.placement;
          return (
            row.jobOrder.equipment === equipment.code &&
            placement !== undefined &&
            placement.endMs > range.fromMs &&
            placement.setupStartMs < range.toMs
          );
        })
        .sort(byStart),
      closed: closedOf(equipment.code),
    };
  };
  const occupied = new Set(rows.map((row) => row.jobOrder.equipment));
  const groups = snapshot.equipmentGroups.flatMap((group) => {
    const machines = snapshot.equipment
      .filter(
        (equipment) =>
          equipment.group === group.code &&
          (equipment.isPlannable || (equipment.unavailableReason && occupied.has(equipment.code))),
      )
      .map(machineOf)
      .filter((machine) => machine.equipment.isPlannable || machine.blocks.length > 0);
    return machines.length === 0
      ? []
      : [
          {
            code: group.code,
            name: group.name,
            ...(group.color !== undefined && { color: group.color }),
            machines,
          },
        ];
  });
  return {
    groups,
    notPlaced: rows
      .filter((row) => isNotPlaced(row.jobOrder) || row.jobOrder.equipment === undefined)
      .sort(byStart),
  };
}

/**
 * What Zoom to fit fits on the board (ADR 0089, Zoom levels): the job orders of the selected order
 * from the first setup start to the last end, or with no order selected every loaded job order.
 */
export function boardFitTargetOf(
  snapshot: GanttSnapshot,
  orderId: string | undefined,
): { readonly span: TimeRange | undefined; readonly name: string } {
  const rows = buildGanttRows(snapshot).flatMap((row) => jobOrderRowsOf(row));
  if (orderId === undefined) return { span: summarySpan(rows), name: 'every loaded job order' };
  const own = rows.filter((row) => row.order.id === orderId);
  return { span: summarySpan(own), name: `order ${own[0]?.order.number ?? orderId}` };
}
