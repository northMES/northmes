// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import type { JobOrderSpan } from '@northmes/planning-domain';
import { usePresentation } from '@northmes/ui';
import { cn } from 'cn';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IconButton } from '../../../../ui/components/icon-button/index.ts';
import { boardQuantity } from '../../board-fields.ts';
import { BoardArticle } from '../../components/board-article/index.ts';
import {
  ColumnResizer,
  type ColumnWidthChange,
  keyedWidth,
  widthWithin,
} from '../../components/column-resizer/index.ts';
import { zoomOverlayReserve } from '../../components/range-controls/index.ts';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { reservationText } from '../../reservation-text.ts';
import type { TimeScale } from '../../timeline/time-scale.ts';
import { GanttMarkerLayer, overlayMarkers } from '../gantt/gantt-marker-layer.tsx';
import { type MovePreview, type NotAllowed, tooltipText } from '../gantt/gantt-move.ts';
import {
  GanttTimeHeader,
  TimeCellShading,
  timeHeaderHeightRem,
} from '../gantt/gantt-time-area.tsx';
import { BoardBlock } from './board-block.tsx';
import { type BoardCellItem, labelStarts } from './board-cells.ts';
import { BoardCluster } from './board-cluster.tsx';
import { BoardLinks, type LinkLane } from './board-links.tsx';
import type { BoardModel } from './board-rows.ts';

/** The board uses the same single-line rows as the order Gantt. */
export const boardRowRem = { notPlaced: 2.5, group: 2.5, machine: 2.5 } as const;

/** The focus keys of the grid's targets, which data-board-focus carries. */
export const focusKeys = {
  block: (jobOrderId: string) => jobOrderId,
  empty: (machine: string) => `empty:${machine}`,
  closure: (machine: string, fromMs: number) => `closure:${machine}:${fromMs}`,
  header: (machine: string) => `header:${machine}`,
  group: (group: string) => `group:${group}`,
} as const;

/** Focus and chunk labels both stay below the visible pinned rows. */
export function boardPinnedHeightRem(model: BoardModel): number {
  return timeHeaderHeightRem + (model.notPlaced.length > 0 ? boardRowRem.notPlaced : 0);
}

export interface BoardGridProps {
  readonly name: string;
  readonly snapshot: GanttSnapshot;
  readonly model: BoardModel;
  /** The cells of each machine row at the scale, blocks and clusters in time order, by machine. */
  readonly cellsOf: (machine: string) => readonly BoardCellItem[];
  readonly scale: TimeScale;
  readonly machineWidth: number;
  /** What a resize of the machine column may make it (#943). */
  readonly machineBounds: { readonly min: number; readonly max: number };
  /** A change of the machine column's width (see ColumnResizer). */
  readonly onMachineWidthChange: ColumnWidthChange;
  readonly timeWidth: number;
  readonly collapsed: ReadonlySet<string>;
  readonly onToggleGroup: (code: string) => void;
  /** The target that holds the grid's one Tab stop. */
  readonly tabStop: string | undefined;
  /** The move in progress, which draws its outline in the row of its target machine. */
  readonly preview?: MovePreview;
  /** The machines the job order in a move may not go to, whose rows are greyed out (#944). */
  readonly notAllowed?: NotAllowed;
  /** The selected order, by id, whose job orders carry aria-selected. */
  readonly selectedOrderId: string | undefined;
  readonly orderFilter?: string;
  readonly onSelectOrder: (orderId: string) => void;
  /** Opens the Details of a job order, by id. */
  readonly onOpenDetails: (jobOrderId: string) => void;
  /** Opens the block menu of a job order at its block. */
  readonly onBlockMenu: (jobOrderId: string, anchor: HTMLElement) => void;
  readonly onFocusTarget: (key: string) => void;
  readonly focusTarget: (key: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  readonly gridRef: (node: HTMLDivElement | null) => void;
  readonly height: number | undefined;
  /** True while the grid still draws the range before, and the range it names is loading. */
  readonly busy?: boolean;
  /** The scroll listener of the endless axis (ADR 0089). */
  readonly onScroll?: () => void;
  /** The bands of the time chunks not loaded, over the machines' time cells (ADR 0089). */
  readonly bands?: ReactNode;
  /**
   * What a machine without blocks says: that it has none in the range, or, while a time chunk of
   * the buffer has no job orders, why, so a week not loaded never reads as empty (ADR 0089).
   */
  readonly emptyText?: string;
}

/**
 * The outline of a move in progress (plan 07, Moving without dragging; design D3, IN4 and IN6):
 * the span the move would write on its target machine, in the draft style, with the tooltip that
 * names it. Decorative: the step messages and the block's name carry the words.
 */
function MoveOutline({
  preview,
  scale,
  snapshot,
}: {
  readonly preview: MovePreview;
  readonly scale: TimeScale;
  readonly snapshot: GanttSnapshot;
}) {
  const formats = usePresentation();
  const left = scale.x(preview.span.setupStartMs);
  return (
    <>
      <span
        aria-hidden
        data-move-preview={preview.jobOrderId}
        data-from-ms={preview.span.setupStartMs}
        data-to-ms={preview.span.endMs}
        data-refused={preview.refused}
        className={cn(
          'pointer-events-none absolute top-1.5 z-[3] h-7 rounded-sm border-3 border-double border-foreground',
          // A refused move, such as one before now, outlines where it was asked for, dashed.
          preview.refused !== undefined && 'border-dashed',
        )}
        style={{
          left: `${left}px`,
          width: `${Math.max(2, scale.x(preview.span.endMs) - left)}px`,
        }}
      />
      <span
        aria-hidden
        data-drag-tooltip
        className="pointer-events-none absolute bottom-0 z-[4] rounded-sm bg-popover px-1.5 py-0.5 font-mono text-tick whitespace-nowrap text-popover-foreground shadow-sm"
        style={{ left: `${left}px` }}
      >
        {tooltipText(preview, snapshot, formats)}
      </span>
    </>
  );
}

/**
 * Where the cascade would put a row that moves with the one in progress, in the draft style and
 * the order color at reduced opacity, as on the Gantt.
 */
function GhostSpan({
  jobOrderId,
  span,
  color,
  scale,
}: {
  readonly jobOrderId: string;
  readonly span: JobOrderSpan;
  readonly color: string;
  readonly scale: TimeScale;
}) {
  const left = scale.x(span.setupStartMs);
  return (
    <span
      aria-hidden
      data-ghost={jobOrderId}
      data-from-ms={span.setupStartMs}
      data-to-ms={span.endMs}
      className="pointer-events-none absolute top-1.5 z-[3] h-7 rounded-sm border-3 border-double border-foreground opacity-45"
      style={{
        left: `${left}px`,
        width: `${Math.max(2, scale.x(span.endMs) - left)}px`,
        background: `var(--${color})`,
      }}
    />
  );
}

/** A row of the grid: the row header column and the time column, as CSS grid columns. */
function Row({
  index,
  heightRem,
  columns,
  className,
  top,
  machine,
  notAllowed,
  children,
}: {
  readonly index: number;
  readonly heightRem: number;
  readonly columns: string;
  readonly className?: string;
  /** The offset in rem at which a sticky row sticks. */
  readonly top?: number;
  /** The machine of a machine row, which a pointer drag reads to find its target. */
  readonly machine?: string;
  /** Whether the job order in a move may not go to the row's machine, which greys it out. */
  readonly notAllowed?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div
      role="row"
      aria-rowindex={index}
      data-machine={machine}
      data-not-allowed={notAllowed || undefined}
      // As wide as its tracks: a sticky cell cannot leave its row, so a row only as wide as the
      // grid would take the machine cells with it once the scroll passes the row's width (#910).
      className={cn('grid w-max min-w-full border-b border-border', className)}
      style={{
        gridTemplateColumns: columns,
        height: `${heightRem}rem`,
        ...(top !== undefined && { top: `${top}rem` }),
      }}
    >
      {children}
    </div>
  );
}

/**
 * The board grid (plan 07, Grid semantics and focus; design D3, Roles and names): role grid named
 * after the plant and the range, the time header as row 1, Not placed as row 2 when populated,
 * then a band per equipment group with its disclosure button and the group's machine rows, each
 * with its row header and one gridcell per job order in time order, or one "No jobs in this
 * range" cell. The machine column and the pinned rows stick while the grid scrolls inside its
 * own container, and the scroll padding keeps a focused cell clear of them (WCAG 2.4.11).
 */
export function BoardGrid({
  name,
  snapshot,
  model,
  cellsOf,
  scale,
  machineWidth,
  machineBounds,
  onMachineWidthChange,
  timeWidth,
  collapsed,
  onToggleGroup,
  tabStop,
  preview,
  notAllowed,
  selectedOrderId,
  orderFilter,
  onSelectOrder,
  onOpenDetails,
  onBlockMenu,
  onFocusTarget,
  focusTarget,
  onKeyDown,
  gridRef,
  height,
  busy,
  onScroll,
  bands,
  emptyText = 'No jobs in this range',
}: BoardGridProps) {
  const columns = `${machineWidth}px ${timeWidth}px`;
  const formats = usePresentation();
  const headerId = useId();
  const machineCount = model.groups.reduce((sum, group) => sum + group.machines.length, 0);
  const tab = (key: string) => (key === tabStop ? 0 : -1);
  // The rows the move in progress carries with it, on their machines, also from outside the range.
  const ghosts = [...(preview?.ghosts ?? new Map<string, JobOrderSpan>())].flatMap(
    ([jobOrderId, span]) => {
      for (const order of snapshot.productionOrders) {
        const row = order.jobOrders.find((each) => each.id === jobOrderId);
        if (row?.equipment !== undefined) {
          return [{ jobOrderId, span, equipment: row.equipment, color: order.color }];
        }
      }
      return [];
    },
  );
  const showNotPlaced = model.notPlaced.length > 0;
  const touchStart = useRef<{ x: number; y: number; cancel: () => void } | undefined>(undefined);
  useLayoutEffect(() => {
    if (showNotPlaced) return () => touchStart.current?.cancel();
  }, [showNotPlaced]);
  // A machine can own the Tab stop while the strip still shows the last focused job.
  // When that job moves to a machine, its successor takes its place, or the new last job.
  const [lastUnplaced, setLastUnplaced] = useState<{ id: string; index: number }>();
  const current = model.notPlaced.findIndex((row) => row.jobOrder.id === lastUnplaced?.id);
  const unplacedIndex =
    current >= 0 ? current : Math.min(lastUnplaced?.index ?? 0, model.notPlaced.length - 1);
  // Refreshes can shift the job or replace it without firing another focus event.
  if (lastUnplaced && current !== lastUnplaced.index) {
    const row = model.notPlaced[unplacedIndex];
    setLastUnplaced(row && { id: row.jobOrder.id, index: unplacedIndex });
  }
  const previousUnplaced = model.notPlaced[unplacedIndex - 1];
  const nextUnplaced = model.notPlaced[unplacedIndex + 1];
  const stepUnplaced = (step: -1 | 1) => {
    const row = step === -1 ? previousUnplaced : nextUnplaced;
    if (row) focusTarget(focusKeys.block(row.jobOrder.id));
  };
  let rowIndex = showNotPlaced ? 2 : 1;
  const bodyRows: ReactNode[] = [];
  const lanes = new Map<string, LinkLane>();
  let bodyRem = 0;
  for (const group of model.groups) {
    rowIndex += 1;
    const open = !collapsed.has(group.code);
    bodyRem += boardRowRem.group;
    bodyRows.push(
      <Row
        key={`group-${group.code}`}
        index={rowIndex}
        heightRem={boardRowRem.group}
        columns={columns}
        className="bg-muted"
      >
        <div
          role="rowheader"
          data-sticky-column
          // Down over the row's bottom border, as the machine row headers do.
          className="sticky start-0 z-20 -mb-px flex items-center border-b border-border bg-muted px-1"
        >
          <button
            type="button"
            tabIndex={tab(focusKeys.group(group.code))}
            data-board-focus={focusKeys.group(group.code)}
            aria-expanded={open}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${group.name}`}
            onClick={() => onToggleGroup(group.code)}
            onFocus={() => onFocusTarget(focusKeys.group(group.code))}
            className="flex h-7 min-h-(--nm-target-min) items-center gap-1.5 rounded-sm px-1 text-xs whitespace-nowrap"
          >
            <ChevronRight aria-hidden className={cn('size-4', open && 'rotate-90')} />
            {group.color !== undefined && (
              <span
                aria-hidden
                className="size-2.5 rounded-full border border-block-border"
                style={{ background: `var(--${group.color})` }}
              />
            )}
            <span className="font-medium">{group.name}</span>
            <span aria-hidden className="text-muted-foreground">
              {group.machines.length === 1 ? '1 machine' : `${group.machines.length} machines`}
            </span>
          </button>
        </div>
      </Row>,
    );
    if (!open) continue;
    for (const machine of group.machines) {
      rowIndex += 1;
      bodyRem += boardRowRem.machine;
      const code = machine.equipment.code;
      const cells = cellsOf(code);
      if (selectedOrderId !== undefined) {
        lanes.set(code, { cells, centerRem: bodyRem - boardRowRem.machine / 2 });
      }
      const starts = labelStarts(cells);
      // A machine the moving job order may not go to is greyed out with a hatch, so the cue does
      // not rest on colour alone, and its row header says so (#944).
      const greyed = notAllowed?.machines.has(code) === true;
      bodyRows.push(
        <Row
          key={code}
          index={rowIndex}
          heightRem={boardRowRem.machine}
          columns={columns}
          machine={code}
          notAllowed={greyed}
        >
          <div
            role="rowheader"
            tabIndex={tab(focusKeys.header(code))}
            data-board-focus={focusKeys.header(code)}
            aria-label={
              greyed
                ? `${machine.equipment.name}, not allowed for ${notAllowed?.operation}`
                : undefined
            }
            onFocus={() => onFocusTarget(focusKeys.header(code))}
            data-sticky-column
            // Down over the row's bottom border with one of its own, so the time area's layers
            // never show through that line either. Focused, it rises over the next row's header,
            // which would hide its focus ring's lower edge, and stays under the pinned rows (z-30).
            className="sticky start-0 z-20 -mb-px flex items-center border-e border-b border-border bg-card px-3 text-sm focus-visible:z-25"
          >
            {group.color !== undefined && (
              <span
                aria-hidden
                className="pointer-events-none absolute inset-y-0 start-0 w-1.5"
                style={{ background: `var(--${group.color})` }}
              />
            )}
            {greyed && (
              // From the group colour's 6 px edge on, so the edge keeps its tint.
              <span
                aria-hidden
                className="planning-not-allowed pointer-events-none absolute inset-y-0 start-1.5 end-0"
              />
            )}
            <span data-machine-name className="relative">
              {machine.equipment.name}
            </span>
          </div>
          <div className="relative bg-lane">
            <TimeCellShading
              boardFocus={(fromMs) => {
                const key = focusKeys.closure(code, fromMs);
                return {
                  'data-board-focus': key,
                  tabIndex: tab(key),
                  onFocus: () => onFocusTarget(key),
                };
              }}
              windows={machine.closed}
              scale={scale}
              nowMs={snapshot.nowMs}
            />
            {greyed && (
              <span
                aria-hidden
                data-not-allowed-hatch
                className="planning-not-allowed pointer-events-none absolute inset-0"
              />
            )}
            {preview !== undefined && preview.equipment === code && (
              <MoveOutline preview={preview} scale={scale} snapshot={snapshot} />
            )}
            {ghosts
              .filter((ghost) => ghost.equipment === code)
              .map((ghost) => (
                <GhostSpan
                  key={ghost.jobOrderId}
                  jobOrderId={ghost.jobOrderId}
                  span={ghost.span}
                  color={ghost.color}
                  scale={scale}
                />
              ))}
            {cells.length === 0 ? (
              <div
                role="gridcell"
                tabIndex={tab(focusKeys.empty(code))}
                data-board-focus={focusKeys.empty(code)}
                data-sticky-column
                onFocus={() => onFocusTarget(focusKeys.empty(code))}
                className={cn(
                  'sticky start-0 inline-flex h-full items-center px-3 text-xs text-muted-foreground',
                  // Its text keeps its contrast over a greyed row's hatch (WCAG 1.4.3).
                  greyed && 'bg-lane',
                )}
                style={{ insetInlineStart: `${machineWidth}px` }}
              >
                {emptyText}
              </div>
            ) : (
              cells.map((cell, index) =>
                cell.kind === 'cluster' ? (
                  <BoardCluster
                    key={cell.key}
                    rows={cell.rows}
                    snapshot={snapshot}
                    machine={machine.equipment.name}
                    span={cell}
                    left={cell.left}
                    width={cell.width}
                    focusKey={cell.key}
                    focusable={tabStop === cell.key}
                    selectedOrderId={selectedOrderId}
                    onFocus={() => onFocusTarget(cell.key)}
                    onSelectOrder={onSelectOrder}
                    onOpenDetails={onOpenDetails}
                  />
                ) : (
                  <BoardBlock
                    key={cell.row.id}
                    row={cell.row}
                    left={cell.left}
                    width={cell.width}
                    labelEnd={cells[index + 1]?.left ?? timeWidth}
                    labelStart={starts[index] ?? timeWidth}
                    snapshot={snapshot}
                    machine={machine.equipment.name}
                    focusable={tabStop === focusKeys.block(cell.row.jobOrder.id)}
                    selected={cell.row.order.id === selectedOrderId}
                    onFocus={() => onFocusTarget(focusKeys.block(cell.row.jobOrder.id))}
                    onSelect={() => onSelectOrder(cell.row.order.id)}
                    onOpenDetails={() => onOpenDetails(cell.row.jobOrder.id)}
                    onMenu={(anchor) => onBlockMenu(cell.row.jobOrder.id, anchor)}
                  />
                ),
              )
            )}
          </div>
        </Row>,
      );
    }
  }
  const headerRem = timeHeaderHeightRem;
  return (
    <div
      ref={gridRef}
      role="grid"
      aria-label={name}
      aria-multiselectable="true"
      aria-rowcount={rowIndex}
      aria-busy={busy || undefined}
      onKeyDown={(event) => {
        // Alt+Left and Alt+Right anywhere in the grid resize the machine column: the grid keeps
        // one Tab stop, so its header's handle is for the pointer (#943).
        const next = keyedWidth(event, machineWidth, { alt: true });
        if (next !== undefined) {
          event.preventDefault();
          onMachineWidthChange(widthWithin(next, machineBounds.min, machineBounds.max), true);
          return;
        }
        onKeyDown(event);
      }}
      onScroll={onScroll}
      className="min-h-0 overflow-auto overscroll-contain rounded-lg border border-border bg-card text-sm"
      style={{
        ...(height !== undefined && { height: `${height}px` }),
        scrollPaddingTop: `calc(${boardPinnedHeightRem(model)}rem + 8px)`,
        scrollPaddingInlineStart: `${machineWidth + 8}px`,
        // The zoom buttons sit over the lower right corner, so focus stays clear of them (2.4.11).
        scrollPaddingBottom: zoomOverlayReserve.bottom,
        scrollPaddingInlineEnd: zoomOverlayReserve.end,
        // One finger scrolls; a pinch zooms the timeline, not the page (ADR 0089).
        touchAction: 'pan-x pan-y',
      }}
    >
      <Row index={1} heightRem={headerRem} columns={columns} className="sticky top-0 z-40 bg-muted">
        <div
          role="columnheader"
          aria-labelledby={`${headerId}-text`}
          className="sticky start-0 z-10 flex flex-col justify-center border-e border-border bg-muted ps-3 pe-[calc(var(--nm-target-min)+0.25rem)]"
        >
          <ColumnResizer
            column="Machines"
            width={machineWidth}
            minWidth={machineBounds.min}
            maxWidth={machineBounds.max}
            focusable={false}
            // A new width rebuilds the time buffer, so a drag draws a line and resizes on release.
            preview="line"
            onWidthChange={onMachineWidthChange}
          />
          {/* The header's name, without the resize handle's. */}
          <span id={`${headerId}-text`} className="flex flex-col">
            <span className="text-xs font-medium">Machines</span>
            <span className="text-xs text-muted-foreground">
              <span className="sr-only">, </span>
              {machineCount} in{' '}
              {model.groups.length === 1 ? '1 group' : `${model.groups.length} groups`}
            </span>
          </span>
        </div>
        <GanttTimeHeader scale={scale} nowMs={snapshot.nowMs} />
      </Row>
      {showNotPlaced && (
        <Row
          index={2}
          heightRem={boardRowRem.notPlaced}
          // Unplaced jobs have no time coordinate. Keep their row at the viewport width
          // so focusing a job scrolls this list without panning the endless time axis.
          columns={`${machineWidth}px minmax(0, 1fr)`}
          className="sticky start-0 z-30 max-w-full bg-lane-alt"
          top={headerRem}
        >
          <div
            role="rowheader"
            className="flex items-center gap-1 border-e border-border bg-lane-alt px-1 text-sm leading-tight"
          >
            Not placed
            <span className="sr-only">, </span>
            <span className="rounded-full bg-muted px-1 text-xs tabular-nums">
              {model.notPlaced.length === 1 ? (
                <>
                  1<span className="sr-only"> job order</span>
                </>
              ) : (
                <>
                  {model.notPlaced.length}
                  <span className="sr-only"> job orders</span>
                </>
              )}
            </span>
            {model.notPlaced.length > 1 && (
              <span className="ms-auto flex">
                {/* Pointer equivalents of Left and Right. Only the current grid target takes Tab. */}
                <IconButton
                  label="Previous unplaced job"
                  size="icon-sm"
                  variant="ghost"
                  tabIndex={-1}
                  disabled={!previousUnplaced}
                  onClick={() => stepUnplaced(-1)}
                >
                  <ChevronLeft />
                </IconButton>
                <IconButton
                  label="Next unplaced job"
                  size="icon-sm"
                  variant="ghost"
                  tabIndex={-1}
                  disabled={!nextUnplaced}
                  onClick={() => stepUnplaced(1)}
                >
                  <ChevronRight />
                </IconButton>
              </span>
            )}
          </div>
          <div
            data-pinned-row
            className="flex touch-pan-y scroll-px-2 items-center gap-2 overflow-hidden px-2"
            onTouchStart={({ touches, currentTarget }) => {
              touchStart.current?.cancel();
              const touch = touches.length === 1 ? touches[0] : undefined;
              if (!touch) return;
              // Capture the next finger even if it taps outside while this one stays still.
              const doc = currentTarget.ownerDocument;
              const cancel = () => {
                doc.removeEventListener('touchstart', cancel, true);
                touchStart.current = undefined;
              };
              touchStart.current = { x: touch.clientX, y: touch.clientY, cancel };
              doc.addEventListener('touchstart', cancel, { capture: true, passive: true });
            }}
            onTouchMove={({ touches }) => {
              if (touches.length > 1) touchStart.current?.cancel();
            }}
            onTouchCancel={() => touchStart.current?.cancel()}
            onTouchEnd={({ touches, changedTouches }) => {
              const start = touchStart.current;
              start?.cancel();
              const end = changedTouches[0];
              if (!start || !end || touches.length !== 0 || changedTouches.length !== 1) return;
              const dx = end.clientX - start.x;
              const dy = end.clientY - start.y;
              if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy)) stepUnplaced(dx < 0 ? 1 : -1);
            }}
          >
            {model.notPlaced.map((row, index) => (
              <div
                key={row.id}
                role="gridcell"
                tabIndex={tab(focusKeys.block(row.jobOrder.id))}
                data-board-focus={focusKeys.block(row.jobOrder.id)}
                data-job-order={row.jobOrder.displayNumber}
                aria-selected={row.order.id === selectedOrderId}
                onFocus={() => {
                  setLastUnplaced({ id: row.jobOrder.id, index });
                  onFocusTarget(focusKeys.block(row.jobOrder.id));
                }}
                onClick={() => onSelectOrder(row.order.id)}
                onDoubleClick={() => onOpenDetails(row.jobOrder.id)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  onBlockMenu(row.jobOrder.id, event.currentTarget);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
                    event.preventDefault();
                    event.stopPropagation();
                    onBlockMenu(row.jobOrder.id, event.currentTarget);
                    return;
                  }
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  if (event.key === 'Enter') onOpenDetails(row.jobOrder.id);
                  else onSelectOrder(row.order.id);
                }}
                className="relative flex h-7 max-w-full shrink-0 items-center gap-1.5 overflow-hidden rounded-sm border border-foreground bg-card px-2 text-xs select-none"
              >
                {row.order.id === selectedOrderId && (
                  <span
                    aria-hidden
                    data-selection-bar
                    className="pointer-events-none absolute inset-x-0 top-0 h-0.75 bg-foreground"
                  />
                )}
                <span className="font-mono font-medium">{row.jobOrder.displayNumber}</span>
                <span className="truncate">
                  <BoardArticle order={row.order} />
                </span>
                <span className="sr-only">
                  , {boardQuantity(row.jobOrder, formats)}, not placed
                </span>
                {row.jobOrder.takenAt && (
                  <span className="truncate">
                    Soft lock: {reservationText(row.jobOrder, snapshot.plant.timeZone, formats)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </Row>
      )}
      <div className="relative">
        {bodyRows}
        {/* A stacking context of its own under the machine column (z-20), so no layer it draws
            reaches over it (#943). */}
        <div
          aria-hidden
          data-overlay
          className="pointer-events-none absolute top-0 z-0"
          style={{ left: `${machineWidth}px`, width: `${timeWidth}px`, height: `${bodyRem}rem` }}
        >
          {bands}
          <GanttMarkerLayer markers={overlayMarkers(snapshot)} scale={scale} />
          {selectedOrderId !== undefined && (
            <BoardLinks
              orderId={selectedOrderId}
              orderFilter={orderFilter}
              lanes={lanes}
              heightRem={bodyRem}
              scale={scale}
              snapshot={snapshot}
            />
          )}
        </div>
      </div>
    </div>
  );
}
