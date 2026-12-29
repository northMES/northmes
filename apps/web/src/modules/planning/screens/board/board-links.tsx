// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatDuration } from '@northmes/contracts/format';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { operationLinks } from '../../operation-links.ts';
import type { TimeScale } from '../../timeline/time-scale.ts';
import { remPx } from '../../use-grid-size.ts';
import { startsBeforeRelease } from '../gantt/gantt-block-states.ts';
import { type GanttLink, GanttLinks } from '../gantt/gantt-links.tsx';
import type { BoardCellItem } from './board-cells.ts';

export interface LinkLane {
  readonly cells: readonly BoardCellItem[];
  readonly centerRem: number;
}

/** IN3: use the drawn cells, including their minimum target widths and the open groups' offsets. */
export function BoardLinks({
  orderId,
  lanes,
  heightRem,
  scale,
  snapshot,
}: {
  readonly orderId: string;
  readonly lanes: ReadonlyMap<string, LinkLane>;
  readonly heightRem: number;
  readonly scale: TimeScale;
  readonly snapshot: GanttSnapshot;
}) {
  const order = snapshot.productionOrders.find((each) => each.id === orderId);
  if (!order) return null;
  const rem = remPx();
  const links: GanttLink[] = [];
  const labels = new Map<string, { x: number; y: number; width: number; text: string }>();
  const blocks = new Map<
    string,
    { lane: LinkLane; cell: Extract<BoardCellItem, { kind: 'block' }> }
  >();
  const machines = new Set(order.jobOrders.map((job) => job.equipment));
  for (const machine of machines) {
    const lane = machine && lanes.get(machine);
    if (!lane) continue;
    for (const cell of lane.cells) {
      if (cell.kind === 'block' && cell.row.order.id === orderId)
        blocks.set(cell.row.id, { lane, cell });
    }
  }
  const jobs = order.jobOrders.filter((job) => blocks.has(job.id));
  const pairs = operationLinks(order, jobs).flatMap(({ predecessors, successors, operation }) =>
    predecessors.flatMap((from) =>
      successors.map((to) => ({ from, to, leadTimeS: operation.leadTimeS })),
    ),
  );
  for (const { from, to, leadTimeS } of pairs) {
    const start = blocks.get(from.id);
    const end = blocks.get(to.id);
    if (!start || !end || !from.placement || !to.placement) continue;
    const { lane: source, cell: before } = start;
    const { lane: target, cell: after } = end;
    // Send-ahead can release the successor inside a block. Only the binding row has that point.
    const release = after.row.analysis?.release;
    const binding = release?.fromJobOrderId === from.id;
    const point = binding ? release.pointMs : from.placement.endMs;
    if (
      point < scale.range.fromMs ||
      point >= scale.range.toMs ||
      to.placement.setupStartMs < scale.range.fromMs
    )
      continue;
    const x1 = point === from.placement.endMs ? before.left + before.width : scale.x(point);
    const x2 = binding ? scale.x(release.atMs) : scale.x(point + leadTimeS * 1000);
    const x3 = after.left;
    const y1 = source.centerRem * rem;
    const y2 = target.centerRem * rem;
    links.push({
      id: `${from.id}-${to.id}`,
      orderId,
      fromId: from.id,
      toId: to.id,
      x1,
      x2: Math.max(x1, x2),
      x3,
      y1,
      y2,
      dashed: x2 > x1,
      selected: true,
      broken: startsBeforeRelease(after.row, snapshot.settings.retoolOverlapsLeadTime),
    });
    if (leadTimeS === 0 || labels.has(to.id)) continue;
    const text = formatDuration(leadTimeS);
    const width = (text.length * 0.46 + 0.75) * rem;
    const left = Math.min(x2, x3 - 16) - width - 4;
    const right = before.left + before.width + 6;
    const clear = (lane: LinkLane, x: number) =>
      x >= 0 &&
      x + width <= scale.widthPx &&
      lane.cells.every((cell) => cell.left >= x + width || cell.left + cell.width <= x);
    const fallback = !clear(target, left) && clear(source, right);
    const x = Math.max(0, Math.min(scale.widthPx - width, fallback ? right : left));
    labels.set(to.id, { x, y: fallback ? y1 : y2, width, text });
  }
  if (!links.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <GanttLinks links={links} width={scale.widthPx} height={heightRem * rem}>
        {[...labels].map(([id, { x, y, width, text }]) => (
          <g key={id} transform={`translate(${x} ${y})`}>
            <rect
              width={width}
              y={-0.6 * rem}
              height={1.2 * rem}
              rx={rem / 2}
              className="fill-card stroke-foreground"
            />
            <text
              x={width / 2}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-foreground font-mono text-xs"
            >
              {text}
            </text>
          </g>
        ))}
      </GanttLinks>
    </div>
  );
}
