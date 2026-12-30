// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { ReactNode } from 'react';
import type { GanttSnapshot } from '../../gantt-data.ts';
import type { TimeScale } from '../../timeline/time-scale.ts';
import { startsBeforeRelease } from './gantt-block-states.ts';
import type { JobOrderRow } from './gantt-rows.ts';
import type { GanttTableRow } from './gantt-tree-pane.tsx';

/** Above this many visible links the view draws the selected order's links only (plan 18). */
export const linkLimit = 200;

interface LinkSpan {
  readonly row: JobOrderRow;
  readonly from: number;
  readonly to: number;
}

/** Index expanded endpoints once per tree, including rows the window has not mounted. */
export function linkSpans(rows: readonly GanttTableRow[]): LinkSpan[] {
  const indexes = new Map(rows.map((row, index) => [row.id, index]));
  return rows.flatMap(({ original: row }, to) => {
    if (row.kind !== 'jobOrder' || !row.analysis?.release) return [];
    const from = indexes.get(row.analysis.release.fromJobOrderId);
    return from === undefined ? [] : [{ row, from, to }];
  });
}

/** One link from a predecessor row's release point to a successor row's start. */
export interface GanttLink {
  readonly id: string;
  readonly orderId: string;
  readonly fromId: string;
  readonly toId: string;
  /** The release point, where the lead time starts. */
  readonly x1: number;
  readonly y1: number;
  /** The release instant, where the lead time ends; equals x1 without lead time. */
  readonly x2: number;
  /** The successor's start. */
  readonly x3: number;
  readonly y2: number;
  /** The lead time is drawn as a dashed segment from x1 to x2. */
  readonly dashed: boolean;
  /** The successor starts before its release: the conflict style with the striped head. */
  readonly broken: boolean;
  readonly selected: boolean;
}

/**
 * Count links that intersect both the row window and the time buffer, even if an endpoint is
 * outside. Above the limit keep the selected order's links alone. Draw those links last.
 */
export function linksOf(
  spans: readonly LinkSpan[],
  window: {
    readonly first: number;
    readonly last: number;
    readonly center: (index: number) => number;
  },
  snapshot: GanttSnapshot,
  scale: TimeScale,
  selectedOrderId: string | undefined,
): { readonly links: GanttLink[]; readonly limited: boolean } {
  const links: GanttLink[] = [];
  for (const { row, from, to } of spans) {
    if (Math.max(from, to) < window.first || Math.min(from, to) > window.last) continue;
    const release = row.analysis?.release;
    const placement = row.jobOrder.placement;
    if (release === undefined || placement === undefined) continue;
    const startMs = snapshot.settings.retoolOverlapsLeadTime
      ? placement.runStartMs
      : placement.setupStartMs;
    // Keep a link that crosses the buffer even when neither endpoint is inside it.
    if (
      Math.max(release.pointMs, release.atMs, startMs) < scale.range.fromMs ||
      Math.min(release.pointMs, release.atMs, startMs) >= scale.range.toMs
    )
      continue;
    links.push({
      id: `${release.fromJobOrderId}-${row.id}`,
      orderId: row.order.id,
      fromId: release.fromJobOrderId,
      toId: row.id,
      x1: scale.x(release.pointMs),
      y1: window.center(from),
      x2: scale.x(release.atMs),
      x3: scale.x(startMs),
      y2: window.center(to),
      dashed: release.atMs > release.pointMs,
      broken: startsBeforeRelease(row, snapshot.settings.retoolOverlapsLeadTime),
      selected: row.order.id === selectedOrderId,
    });
  }
  const limited = links.length > linkLimit;
  const shown = limited ? links.filter((link) => link.selected) : links;
  shown.sort((a, b) => Number(a.selected) - Number(b.selected));
  return { links: shown, limited };
}

/** Turn between rows so even consecutive jobs leave room for the arrow before the successor. */
function solidPath(link: GanttLink): string {
  const middle = (link.y1 + link.y2) / 2;
  const elbow = Math.min(link.x2, link.x3 - 16);
  return `M${link.x2} ${link.y1} V${middle} H${elbow} V${link.y2} H${link.x3 - 9}`;
}

/** The arrowhead at the successor's start, pointing the way the link runs. */
function arrow(link: GanttLink): string {
  const tip = link.x3 - 3;
  const back = tip - 7;
  return `${tip},${link.y2} ${back},${link.y2 - 4} ${back},${link.y2 + 4}`;
}

/**
 * The SVG link overlay over the time area (plan 18, Shared pieces): a 1.5 px line in the
 * foreground token, the lead time dashed, an arrowhead at the successor's start; a broken link in
 * the warning token with the striped head; the selected order's links on top at full
 * opacity. Links are not focusable: the relation lives in the successor row's name.
 */
export function GanttLinks({
  links,
  width,
  height,
  children,
}: {
  readonly children?: ReactNode;
  readonly links: readonly GanttLink[];
  readonly width: number;
  readonly height: number;
}) {
  return (
    <svg
      aria-hidden
      data-links
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="pointer-events-none absolute top-0 left-0 overflow-visible"
    >
      <title>Links between operations</title>
      <defs>
        <pattern
          id="gantt-link-stripes"
          width="4"
          height="4"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect width="2" height="4" fill="currentColor" />
        </pattern>
      </defs>
      {links.map((link) => (
        <g
          key={link.id}
          data-link={link.id}
          data-broken={link.broken || undefined}
          data-selected={link.selected || undefined}
          style={{ color: link.broken ? 'var(--warning)' : 'var(--foreground)' }}
          opacity={link.selected || link.broken ? 1 : 0.6}
        >
          {link.dashed && (
            <path
              data-lead
              d={`M${link.x1} ${link.y1} L${link.x2} ${link.y1}`}
              fill="none"
              stroke="currentColor"
              strokeWidth={link.selected || link.broken ? 2 : 1.5}
              strokeDasharray="4 3"
            />
          )}
          <path
            d={solidPath(link)}
            fill="none"
            stroke="currentColor"
            strokeWidth={link.selected || link.broken ? 2 : 1.5}
          />
          {link.broken && (
            <rect
              data-striped-head
              x={link.x3 + 2}
              y={link.y2 - 7}
              width="10"
              height="14"
              fill="url(#gantt-link-stripes)"
              stroke="currentColor"
              strokeWidth="1"
            />
          )}
          <polygon points={arrow(link)} fill="currentColor" />
        </g>
      ))}
      {children}
    </svg>
  );
}
