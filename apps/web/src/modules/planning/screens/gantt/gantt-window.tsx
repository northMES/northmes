// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defaultRangeExtractor, measureElement, useVirtualizer } from '@tanstack/react-virtual';
import { memo, type ReactNode, type RefObject, useCallback, useEffect, useMemo } from 'react';
import { useMoveOf } from '../../move-store.ts';
import { remPx } from '../../use-grid-size.ts';
import { useGanttView } from './gantt-context.ts';
import { GanttLinks, linkSpans, linksOf } from './gantt-links.tsx';
import { GanttMarkerLayer, overlayMarkers } from './gantt-marker-layer.tsx';
import { notPlacedHeightRem } from './gantt-not-placed-row.tsx';
import { rowHeightRem } from './gantt-rows.ts';
import { timeHeaderHeightRem } from './gantt-time-area.tsx';
import type { GanttTableRow } from './gantt-tree-pane.tsx';

type DrawRow = (
  row: GanttTableRow,
  index: number,
  top: number,
  measure: (node: HTMLDivElement | null) => void,
) => ReactNode;

// Scrolling changes the window, but not the cells of rows that stay in it.
const WindowRow = memo(function WindowRow({
  draw,
  row,
  index,
  top,
  measure,
}: {
  readonly draw: DrawRow;
  readonly row: GanttTableRow;
  readonly index: number;
  readonly top: number;
  readonly measure: (node: HTMLDivElement | null) => void;
}) {
  return draw(row, index, top, measure);
});

/** The scroll subscription stays here so a new window does not redraw the toolbar or the workload. */
export function GanttWindow({
  showNotPlaced,
  grid,
  rows,
  focusedId,
  draw,
  paneWidth,
  onLimited,
  children,
}: {
  readonly grid: RefObject<HTMLElement | null>;
  readonly showNotPlaced: boolean;
  readonly rows: readonly GanttTableRow[];
  readonly focusedId: string | undefined;
  readonly draw: DrawRow;
  readonly paneWidth: number;
  readonly onLimited: (limited: boolean) => void;
  readonly children: ReactNode;
}) {
  const { snapshot, scale, selectedOrderId, move } = useGanttView();
  const moving = useMoveOf(move?.store, (value) => value?.state.jobOrderId);
  const pinned = useMemo(
    () => rows.flatMap((row, index) => (row.id === focusedId || row.id === moving ? [index] : [])),
    [rows, focusedId, moving],
  );
  const rem = remPx();
  const margin = (timeHeaderHeightRem + (showNotPlaced ? notPlacedHeightRem : 0)) * rem;
  const virtual = useVirtualizer<HTMLElement, HTMLDivElement>({
    count: rows.length,
    getScrollElement: () => grid.current,
    getItemKey: useCallback((index: number) => rows[index]?.id ?? index, [rows]),
    estimateSize: (index) => rowHeightRem[rows[index]?.original.kind ?? 'order'] * rem,
    scrollMargin: margin,
    overscan: 8,
    rangeExtractor: useCallback(
      (range: Parameters<typeof defaultRangeExtractor>[0]) =>
        [...new Set([...defaultRangeExtractor(range), ...pinned])].sort((a, b) => a - b),
      [pinned],
    ),
    // A row hidden during measurement keeps its estimate until it has a layout box.
    measureElement: (node, entry, instance) =>
      measureElement(node, entry, instance) ||
      instance.options.estimateSize(Number(node.dataset.index)),
  });
  const items = virtual.getVirtualItems();
  const height = virtual.getTotalSize();
  const width = Math.ceil(scale.widthPx);
  const spans = useMemo(() => linkSpans(rows), [rows]);
  // The range excludes the focus and drag pins. They must not extend the link window.
  const range = virtual.range;
  const { links, limited } =
    range === null
      ? { links: [], limited: false }
      : linksOf(
          spans,
          {
            first: range.startIndex - virtual.options.overscan,
            last: range.endIndex + virtual.options.overscan,
            center: (index) => {
              const item = virtual.measurementsCache[index];
              if (!item) throw new Error('Missing Gantt row measurement');
              return item.start - margin + item.size / 2;
            },
          },
          snapshot,
          scale,
          selectedOrderId,
        );
  useEffect(() => onLimited(limited), [limited, onLimited]);
  return (
    <div className="relative" style={{ height }}>
      {items.map(({ index, start }) => {
        const row = rows[index];
        return (
          row && (
            <WindowRow
              key={row.id}
              draw={draw}
              row={row}
              index={index}
              top={start - margin}
              measure={virtual.measureElement}
            />
          )
        );
      })}
      {/* Keep the overlay below the sticky tree panes. */}
      <div
        aria-hidden
        data-overlay
        className="pointer-events-none absolute top-0 z-0 overflow-clip"
        style={{ left: paneWidth, width, height }}
      >
        {children}
        <GanttMarkerLayer markers={overlayMarkers(snapshot)} scale={scale} />
        <GanttLinks links={links} width={width} height={height} />
      </div>
    </div>
  );
}
