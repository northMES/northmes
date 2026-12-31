// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { usePresentation } from '@northmes/ui';
import { cn } from 'cn';
import { type KeyboardEvent, useId, useLayoutEffect, useRef } from 'react';
import { useMoveOf } from '../../move-store.ts';
import { blockContent, GanttBlock, GanttMovePreview } from './gantt-block.tsx';
import { useGanttView } from './gantt-context.ts';
import { GanttMarkerLayer, rowMarkers } from './gantt-marker-layer.tsx';
import { rowHeightRem, rowSpan, summaryName } from './gantt-rows.ts';
import { SummaryBar, TimeCellShading } from './gantt-time-area.tsx';
import {
  type GanttColumn,
  GanttRowHeader,
  type GanttTableRow,
  TreePane,
  type TreePaneLayout,
} from './gantt-tree-pane.tsx';

export interface GanttRowProps {
  readonly row: GanttTableRow;
  readonly columns: readonly GanttColumn[];
  /** The CSS grid template the header row shares, one track for the tree pane and one for time. */
  readonly gridTemplateColumns: string;
  /** The tree pane's width and its columns' tracks (#943). */
  readonly pane: TreePaneLayout;
  readonly rowIndex: number;
  /** The virtualizer counts only data rows. The accessible index includes pinned rows. */
  readonly virtualIndex: number;
  readonly top: number;
  readonly measure: (node: HTMLDivElement | null) => void;
  readonly setSize: number;
  readonly posInSet: number;
  /** The row that holds the roving tabindex. */
  readonly focused: boolean;
  readonly onFocus: () => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** A click selects the row's order; with Shift it adds the order to the selection (plan 18, Runs). */
  readonly onSelect: (extend?: boolean) => void;
  /** A double click opens the row's Details; a single click only selects, so the Gantt stays workable (#884). */
  readonly onOpen: () => void;
  readonly onToggle: () => void;
}

/**
 * One row of the treegrid (plan 18, Tree grid semantics): aria-level, aria-setsize, aria-posinset
 * and, on a run or an order row, aria-expanded; the rowheader, the tree columns as gridcells and one
 * gridcell for the time area, which holds the summary bar or the block. A row is a tab stop under
 * the roving tabindex; the keys of row focus mode arrive through onKeyDown. The tree cells sit in
 * the tree pane, which covers the time cell where they meet (#943).
 */
export function GanttRowView({
  row,
  columns,
  gridTemplateColumns,
  pane,
  rowIndex,
  virtualIndex,
  top,
  measure,
  setSize,
  posInSet,
  focused,
  onFocus,
  onKeyDown,
  onSelect,
  onOpen,
  onToggle,
}: GanttRowProps) {
  const formats = usePresentation();
  const view = useGanttView();
  const {
    scale,
    snapshot,
    closedWindows,
    closedWindowsOf,
    selectedOrderIds,
    chainRowIds,
    timeZone,
    zoneLabel,
    machineName,
  } = view;
  const original = row.original;
  const reference = original.kind === 'order' && original.referenceTo;
  const level = row.depth + 1;
  const expanded = row.getIsExpanded();
  const selected =
    original.kind === 'run'
      ? original.run.orderIds.some((id) => selectedOrderIds.has(id))
      : selectedOrderIds.has(original.order.id);
  const summary = original.kind !== 'jobOrder';
  const heightRem = rowHeightRem[original.kind];
  const span = summary && !reference ? rowSpan(original) : undefined;
  const placement = original.kind === 'jobOrder' ? original.jobOrder.placement : undefined;
  const moving = useMoveOf(view.move?.store, (move) => move?.state.jobOrderId === original.id);
  const showBlock =
    placement !== undefined &&
    (moving ||
      (placement.setupStartMs < scale.range.toMs &&
        (placement.endMs > scale.range.fromMs || placement.setupStartMs >= scale.range.fromMs)));
  const timeCell = useRef<HTMLDivElement>(null);
  const labelId = useId();
  useLayoutEffect(() => {
    const cell = timeCell.current;
    if (showBlock && cell && document.activeElement === cell) {
      cell.querySelector<HTMLElement>('[data-block]')?.focus({ preventScroll: true });
    }
  }, [showBlock]);
  const shading =
    original.kind === 'jobOrder' ? closedWindowsOf(original.jobOrder.equipment) : closedWindows;
  const onChain = chainRowIds.has(original.id);
  const fallback =
    !summary && !showBlock ? blockContent(original, view, onChain, labelId, formats) : undefined;
  const markers = reference ? [] : rowMarkers(original, snapshot, scale, { onChain });
  const background = original.kind === 'jobOrder' ? 'bg-lane' : 'bg-muted';
  return (
    <div
      role="row"
      ref={measure}
      data-index={virtualIndex}
      aria-level={level}
      aria-setsize={setSize}
      aria-posinset={posInSet}
      aria-rowindex={rowIndex}
      // Only a row with rows under it is expanded or collapsed: an order with no job orders is a leaf.
      aria-expanded={row.getCanExpand() ? expanded : undefined}
      aria-selected={reference ? undefined : selected}
      tabIndex={focused ? 0 : -1}
      data-row-id={original.id}
      data-row-kind={reference ? 'reference' : original.kind}
      onFocus={(event) => {
        if (event.currentTarget.contains(event.target)) onFocus();
      }}
      onKeyDown={onKeyDown}
      onClick={(event) => (reference ? onOpen() : onSelect(event.shiftKey))}
      onDoubleClick={(event) => {
        // Shift is the selection modifier (plan 18, Runs): a Shift+double click only extends.
        if (event.shiftKey) return;
        // The expand toggle and the row menu stop their clicks, but the dblclick that two of them
        // make still reaches the row: it opens nothing from a control that is not the block, nor
        // from a portal (the hover card) that React bubbles through.
        const target = event.target as Element;
        if (!event.currentTarget.contains(target)) return;
        const control = target.closest('button');
        if (control !== null && control.dataset.block === undefined) return;
        onOpen();
      }}
      className={cn(
        // As wide as its tracks: a sticky cell cannot leave its row, so a row only as wide as the
        // grid would take the tree cells with it once the scroll passes the row's width (#890).
        'absolute grid w-max min-w-full border-b border-border outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        background,
        original.kind === 'run' && 'border-s-4 border-s-foreground/60',
      )}
      // Tailwind has no side variant of the border style, so the run's double start edge is inline.
      style={{
        top,
        gridTemplateColumns,
        height: `${heightRem}rem`,
        ...(original.kind === 'run' && { borderInlineStartStyle: 'double' }),
      }}
    >
      <TreePane layout={pane} className={background} selected={!reference && selected}>
        {columns.map((column, index) =>
          index === 0 ? (
            <div
              key={column.id}
              role="rowheader"
              className={cn(
                'flex min-w-0 items-center gap-1.5 overflow-hidden border-e border-border pe-2',
                background,
              )}
              style={{ paddingInlineStart: `${0.5 + (level - 1)}rem` }}
            >
              {reference ? (
                <button
                  type="button"
                  tabIndex={-1}
                  className="min-h-(--nm-target-min) min-w-(--nm-target-min) truncate text-sm text-link underline"
                >
                  Go to order {original.order.number}
                </button>
              ) : (
                <GanttRowHeader row={row} expanded={expanded} onToggle={onToggle} />
              )}
            </div>
          ) : (
            <div
              key={column.id}
              role="gridcell"
              className={cn(
                'flex min-w-0 items-center overflow-hidden border-e border-border px-2 text-xs whitespace-nowrap',
                background,
                column.numeric && 'justify-end tabular-nums',
              )}
            >
              {/* A value cut short by a narrow column ends in an ellipsis. */}
              <span className="min-w-0 truncate">
                {!reference && column.cell(original, { timeZone, zoneLabel, machineName })}
              </span>
            </div>
          ),
        )}
      </TreePane>
      {reference ? (
        <div role="gridcell" />
      ) : summary ? (
        <div
          role="gridcell"
          tabIndex={-1}
          data-cell-focus
          aria-label={summaryName(original, timeZone, formats)}
          className="relative overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <TimeCellShading windows={shading} scale={scale} nowMs={snapshot.nowMs} />
          <GanttMarkerLayer markers={markers} scale={scale} />
          {span !== undefined &&
            span.fromMs < scale.range.toMs &&
            (span.toMs > scale.range.fromMs || span.fromMs >= scale.range.fromMs) && (
              <SummaryBar span={span} scale={scale} run={original.kind === 'run'} />
            )}
        </div>
      ) : (
        <div
          role="gridcell"
          className="relative overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          ref={timeCell}
          // Keep the cell focusable while a buffer shift replaces it as the ArrowRight target.
          tabIndex={-1}
          {...(!showBlock && {
            'data-cell-focus': true,
            ...fallback?.attributes,
          })}
        >
          {fallback?.label}
          <TimeCellShading windows={shading} scale={scale} nowMs={snapshot.nowMs} />
          <GanttMarkerLayer markers={markers} scale={scale} />
          {showBlock && (
            <GanttBlock
              row={original}
              selected={selected}
              onChain={onChain}
              onSelect={() => onSelect()}
            />
          )}
          <GanttMovePreview row={original} />
        </div>
      )}
    </div>
  );
}
