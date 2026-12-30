// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatDuration } from '@northmes/contracts/format';
import type { GanttJobOrder, GanttOrder, GanttSnapshot } from '../../gantt-data.ts';
import { matchesOrderFilter } from '../../gantt-search.ts';
import { operationLinks } from '../../operation-links.ts';
import type { TimeRange, TimeScale } from '../../timeline/time-scale.ts';
import { remPx } from '../../use-grid-size.ts';
import { type GanttLink, GanttLinks, startsBeforeRelease } from '../gantt/index.ts';
import { type BoardCellItem, labelStarts, outsideLabelWidth } from './board-cells.ts';

export interface LinkLane {
  readonly cells: readonly BoardCellItem[];
  readonly centerRem: number;
}

/** Check a candidate against the furthest occupied edge before its right side. */
function labelSpace(widthPx: number) {
  const occupied = new Map<LinkLane, number[]>();
  const labels = new Map<LinkLane, { left: number; right: number }[]>();
  return (lane: LinkLane, x: number, width: number) => {
    if (x < 0 || x + width > widthPx) return false;
    const { cells } = lane;
    let edges = occupied.get(lane);
    if (!edges) {
      edges = labelStarts(cells).map((start, index) => {
        const cell = cells[index];
        const end = cells[index + 1]?.left ?? widthPx;
        const outside = cell?.kind === 'block' ? outsideLabelWidth(cell.width, start, end) : 0;
        return outside ? start + outside : start - 6;
      });
      occupied.set(lane, edges);
    }
    let low = 0;
    let high = cells.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if ((cells[mid]?.left ?? widthPx) < x + width) low = mid + 1;
      else high = mid;
    }
    if ((edges[low - 1] ?? 0) > x) return false;
    const placed = labels.get(lane) ?? [];
    if (placed.some(({ left, right }) => left < x + width && right > x)) return false;
    placed.push({ left: x, right: x + width });
    labels.set(lane, placed);
    return true;
  };
}

/** Skip split groups wholly on one side without constructing their Cartesian product. */
function* intersectingPairs(
  order: GanttOrder,
  jobs: GanttJobOrder[],
  snapshot: GanttSnapshot,
  { fromMs, toMs }: TimeRange,
) {
  const side = (ms: number) => (ms < fromMs ? 'before' : ms >= toMs ? 'after' : 'inside');
  const endSide = (job: GanttJobOrder) => side(job.placement?.endMs ?? 0);
  for (const { predecessors, successors, operation } of operationLinks(order, jobs)) {
    const byEnd = Map.groupBy(predecessors, endSide);
    const byId = new Map(predecessors.map((job) => [job.id, job]));
    for (const to of successors) {
      if (!to.placement) continue;
      const analysis = snapshot.analysis.jobOrders[to.id];
      const release = analysis?.release;
      const start = snapshot.settings.retoolOverlapsLeadTime
        ? to.placement.runStartMs
        : to.placement.setupStartMs;
      const broken = startsBeforeRelease(
        { jobOrder: to, analysis },
        snapshot.settings.retoolOverlapsLeadTime,
      );
      for (const [position, rows] of byEnd) {
        if (position !== 'inside' && position === side(start)) continue;
        for (const from of rows) {
          if (from.id !== release?.fromJobOrderId) yield { from, to, broken };
        }
      }
      // Send-ahead can release the successor inside a block, well before its end.
      if (
        !release ||
        Math.max(release.pointMs, release.atMs, start) < fromMs ||
        Math.min(release.pointMs, release.atMs, start) >= toMs
      )
        continue;
      const from = byId.get(release.fromJobOrderId);
      if (from) yield { from, to, broken, release, leadTimeS: operation.leadTimeS };
    }
  }
}

/** IN3: use the drawn cells, including their minimum target widths and the open groups' offsets. */
export function BoardLinks({
  orderId,
  orderFilter,
  lanes,
  heightRem,
  scale,
  snapshot,
}: {
  readonly orderId: string;
  readonly orderFilter?: string | undefined;
  readonly lanes: ReadonlyMap<string, LinkLane>;
  readonly heightRem: number;
  readonly scale: TimeScale;
  readonly snapshot: GanttSnapshot;
}) {
  const order = snapshot.productionOrders.find((each) => each.id === orderId);
  if (!order || !matchesOrderFilter(order.number, orderFilter)) return null;
  const rem = remPx();
  const links: GanttLink[] = [];
  const labels = new Map<string, { x: number; y: number; width: number; text: string }>();
  const clear = labelSpace(scale.widthPx);
  const cellsByJob = new Map<string, BoardCellItem>();
  const machines = new Set(order.jobOrders.map((job) => job.equipment));
  for (const machine of machines) {
    const lane = machine && lanes.get(machine);
    if (!lane) continue;
    for (const cell of lane.cells) {
      if (cell.kind === 'block') {
        if (cell.row.order.id === orderId) cellsByJob.set(cell.row.id, cell);
      } else {
        for (const row of cell.rows) {
          if (row.order.id === orderId) cellsByJob.set(row.id, cell);
        }
      }
    }
  }
  const { fromMs, toMs } = scale.range;
  // Keep loaded placements beyond the buffer. Inside it, require a visible block or cluster.
  const endpoints = new Map<string, { lane: LinkLane; start: number; end: number }>();
  const jobs = order.jobOrders.filter((job) => {
    const lane = job.equipment && lanes.get(job.equipment);
    if (!lane || !job.placement) return false;
    const { setupStartMs, runStartMs, endMs } = job.placement;
    const cell = cellsByJob.get(job.id);
    if (!cell && endMs > fromMs && setupStartMs < toMs) return false;
    endpoints.set(job.id, {
      lane,
      start: snapshot.settings.retoolOverlapsLeadTime
        ? scale.x(runStartMs)
        : cell && setupStartMs >= fromMs
          ? cell.left
          : scale.x(setupStartMs),
      end: cell && endMs < toMs ? cell.left + cell.width : scale.x(endMs),
    });
    return true;
  });
  for (const { from, to, broken, release, leadTimeS } of intersectingPairs(
    order,
    jobs,
    snapshot,
    scale.range,
  )) {
    const before = endpoints.get(from.id);
    const after = endpoints.get(to.id);
    if (!before || !after) continue;
    const source = before.lane;
    const target = after.lane;
    // A send-ahead point inside the job keeps its time even when the target is wider.
    const x1 =
      release && release.pointMs !== from.placement?.endMs ? scale.x(release.pointMs) : before.end;
    const releaseX = release ? scale.x(release.atMs) : x1;
    // When the minimum target covers the whole lead, draw its span from the target edge.
    const x2 =
      release && release.atMs > release.pointMs && releaseX <= x1
        ? x1 + Math.max(1, releaseX - scale.x(release.pointMs))
        : releaseX;
    const x3 = after.start;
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
      broken,
    });
    if (!leadTimeS) continue;
    const text = formatDuration(leadTimeS);
    const width = (text.length * 0.46 + 0.75) * rem;
    const left = Math.min(x2, x3 - 16) - width - 4;
    const right = before.end + 6;
    if (clear(target, left, width)) {
      labels.set(to.id, { x: left, y: y2, width, text });
    } else if (clear(source, right, width)) {
      labels.set(to.id, { x: right, y: y1, width, text });
    }
  }
  if (!links.length) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <GanttLinks links={links} width={scale.widthPx} height={heightRem * rem}>
        {[...labels].map(([id, { x, y, width, text }]) => (
          <g key={id} transform={`translate(${x} ${y})`}>
            <rect
              width={width}
              className="h-5 -translate-y-1/2 fill-card stroke-foreground [rx:var(--radius)] [transform-box:fill-box]"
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
