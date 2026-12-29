// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { GanttOrder } from './gantt-data.ts';

/** Pair consecutive operations before culling so a hidden step never joins its neighbours. */
export function operationLinks(order: GanttOrder) {
  const operations = [...order.operations].sort((a, b) => a.sequence - b.sequence);
  const jobs = Map.groupBy(order.jobOrders, (job) => job.operationId);
  return operations.flatMap((operation, index) => {
    const previous = operations[index - 1];
    if (!previous) return [];
    const predecessors = jobs.get(previous.id) ?? [];
    const successors = jobs.get(operation.id) ?? [];
    return predecessors.flatMap((from) =>
      successors.map((to) => ({ from, to, leadTimeS: operation.leadTimeS })),
    );
  });
}
