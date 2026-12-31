// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import type { Presentation } from '@northmes/contracts/format';
import type { JobOrderSpan } from '@northmes/planning-domain';
import { usePresentation } from '@northmes/ui';
import { cn } from 'cn';
import { CircleCheck, Clock, Lock, Pencil, TriangleAlert } from 'lucide-react';
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../ui/primitives/tooltip.tsx';
import { blockDensity, blockLines } from '../../board-fields.ts';
import { BoardArticle } from '../../components/board-article/index.ts';
import { useMoveOf } from '../../move-store.ts';
import {
  autoscrollStep,
  revealDelta,
  type VisibleArea,
  visibleAreaOf,
} from '../../timeline/autoscroll.ts';
import { isCoarseLevel, type TimeScale } from '../../timeline/time-scale.ts';
import { blockFacts, blockStates } from './gantt-block-states.ts';
import { type GanttViewContext, useGanttView } from './gantt-context.ts';
import { GanttHoverCard, GanttHoverFields, hoverFields } from './gantt-hover-card.tsx';
import { pointerStart, tooltipText } from './gantt-move.ts';
import type { JobOrderRow } from './gantt-rows.ts';
import { jobOrderTitle } from './gantt-rows.ts';

/** Minimum width for the material cue. */
const cueWidth = 16;

/** Below this width a hollow segment is not drawn at Week and 4 weeks zoom (plan 18). */
const hollowMinPx = 2;

/** The pointer travel from which a press is a drag, not a click. */
const dragThresholdPx = 3;

/** The frame the autoscroll speed is set for, 1/60 s, in ms. */
const frameMs = 1000 / 60;

/**
 * Where a span draws on the time axis, at least 2 px wide: the one layout of a committed block,
 * the move preview and a ghost span, so the preview shows the block the drop draws (#898).
 */
export function blockBox(
  scale: TimeScale,
  span: Pick<JobOrderSpan, 'setupStartMs' | 'endMs'>,
): { readonly left: number; readonly width: number } {
  const left = scale.x(span.setupStartMs);
  return { left, width: Math.max(2, scale.x(span.endMs) - left) };
}

/** A time cell keeps the block's full name even when its placement is outside the buffer. */
export function blockContent(
  row: JobOrderRow,
  view: GanttViewContext,
  onChain: boolean,
  id: string,
  formats: Presentation,
  width?: number,
) {
  const { snapshot, machineName, draftRowIds, boardFields, materialShortages } = view;
  const inDraft = draftRowIds?.has(row.jobOrder.id) === true;
  const material = materialShortages?.get(row.operation.displayNumber);
  const lines = blockLines(boardFields.block, row, snapshot, machineName, 'gantt', formats);
  const facts = blockFacts(row, snapshot, machineName(row.jobOrder.equipment), formats, {
    onChain,
    inDraft,
    material,
    extraNames: lines.extraNames,
  });
  const title = jobOrderTitle(row);
  const articleIndex = lines.inline.findIndex((field) => field.id === 'article');
  const visible =
    width !== undefined && (articleIndex === 0 || (articleIndex > 0 && width >= blockDensity.full));
  const article = row.order.articleName ? (
    <span id={`${id}-article`}>
      <BoardArticle order={row.order} />
      <span className="sr-only">,</span>
    </span>
  ) : (
    row.order.article
  );
  const label = row.order.articleName ? (
    <>
      <span id={id} hidden>
        {title},
      </span>
      {!visible && <span className="sr-only">{article}</span>}
      <span id={`${id}-facts`} hidden>
        {facts}
      </span>
    </>
  ) : null;
  const attributes = label
    ? { 'aria-labelledby': `${id} ${id}-article ${id}-facts` }
    : { 'aria-label': `${title}, ${row.order.article}, ${facts}` };
  return { inDraft, material, lines, label, attributes, article };
}

/**
 * The one block of a job order row (plan 18, Blocks across closed time; plan 07, Block states):
 * one target from setup start to end in the order color, the setup part lighter,
 * the closed segments inside it hollow, the state cues in shape and in the name, the 3 px
 * selection bar on top when its order is selected, and the hover card on hover and on focus. A
 * pointer drag moves it in time (plan 18, Moves on the order Gantt): the preview outline follows
 * the snapped drop, with the drag tooltip and the ghost spans of the rows the cascade would move;
 * M enters keyboard move mode on the focused block.
 */
export function GanttBlock({
  row,
  selected,
  onChain,
  onSelect,
}: {
  readonly row: JobOrderRow;
  readonly selected: boolean;
  /** The row is on the highlighted critical chain. */
  readonly onChain: boolean;
  readonly onSelect: () => void;
}) {
  const formats = usePresentation();
  const view = useGanttView();
  const { scale, snapshot, machineName, move, boardFields } = view;
  const { jobOrder, operation, order } = row;
  // The press in progress: where it started, whether it has become a drag, where the pointer is,
  // and the scroller it drags in with its position at the start, its visible time area, whether
  // the pointer has been outside the autoscroll margin since the drag began, and the autoscroll
  // frame (#899).
  const press = useRef<
    | {
        clientX: number;
        setupStartMs: number;
        dragging: boolean;
        pointerX: number;
        pointerY: number;
        scroller: HTMLElement | null;
        scrollLeft: number;
        area?: VisibleArea;
        armed: boolean;
        frame?: number;
        frameMs?: number;
      }
    | undefined
  >(undefined);
  // A block that goes away during a drag leaves no autoscroll frame behind.
  useEffect(
    () => () => {
      const frame = press.current?.frame;
      if (frame !== undefined) cancelAnimationFrame(frame);
    },
    [],
  );
  // The scale, the move and now of the latest render, for the autoscroll frames to read.
  const latest = useRef({ scale, move, nowMs: snapshot.nowMs });
  useLayoutEffect(() => {
    latest.current = { scale, move, nowMs: snapshot.nowMs };
  });
  // The click the browser fires after a drop is not a selection.
  const dropped = useRef(false);
  // The focused block is described by the hover card's fields (#902), so a screen reader reads
  // what the card shows, also after a click or Escape closed the card. Only the focused block
  // holds the hidden list.
  const [focused, setFocused] = useState(false);
  // A buffer shift can unmount the button during ordinary scrolling. Hand focus to its
  // pinned row before the browser drops it to the document, without undoing the scroll.
  useLayoutEffect(() => {
    return () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.dataset.block === jobOrder.id) {
        active.closest<HTMLElement>('[data-row-id]')?.focus({ preventScroll: true });
      }
    };
  }, [jobOrder.id]);
  const descriptionId = useId();
  // Only how this row moves, if it does: the position of a move draws in its preview layer (#898).
  const movedBy = useMoveOf(move?.store, (each) =>
    each?.state.jobOrderId === jobOrder.id ? each.state.source : undefined,
  );
  const moving = movedBy !== undefined;
  const inMoveMode = movedBy === 'keyboard';
  if (jobOrder.placement === undefined) return null;
  const { placement } = jobOrder;
  const { left, width } = blockBox(scale, placement);
  const {
    inDraft,
    material,
    lines,
    label: accessibleLabel,
    attributes,
    article,
  } = blockContent(row, view, onChain, `${descriptionId}-name`, formats, width);
  const states = blockStates(row, snapshot, { onChain, inDraft, material });
  const short = material !== undefined && material.length > 0;
  const locked = states.some((state) => state.kind === 'locked');
  const conflict = states.some((state) => state.kind === 'conflict');
  const late = states.some((state) => state.kind === 'late');
  const setupWidth = jobOrder.plannedSetupS > 0 ? scale.x(placement.runStartMs) - left : 0;
  const label = (
    <>
      <span className="font-mono">{operation.displayNumber}</span>
      {lines.first && <> {lines.inline[0]?.id === 'article' ? article : lines.first}</>}
    </>
  );
  const outside = width < blockDensity.compact;
  const coarse = isCoarseLevel(scale.zoom);
  const hollows = placement.segments
    .slice(1)
    .map((segment, index) => {
      const before = placement.segments[index];
      const fromMs = before?.toMs ?? segment.fromMs;
      const x = scale.x(fromMs) - left;
      const w = scale.x(segment.fromMs) - left - x;
      return { fromMs, toMs: segment.fromMs, x, w };
    })
    .filter((hollow) => hollow.w > 0 && !(coarse && hollow.w < hollowMinPx));
  // Text over a hollow sits on the order color: a hollow segment shows the lane color, which is dark
  // in the dark theme while the text is pure black, so text over a hollow could not be read (#882).
  // The outlines and the conflict edge sit above the text at z-[3]. A finished
  // job order is drawn muted, with the order color as its leading edge, a dotted border and the
  // finished cue (ADR 0089, Time before now); an overdue one keeps its color.
  const finished = jobOrder.status === 'finished';
  const color = finished ? 'var(--muted)' : `var(--${order.color})`;

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || move === undefined) return;
    const scroller = event.currentTarget.closest<HTMLElement>('[role="treegrid"]');
    press.current = {
      clientX: event.clientX,
      setupStartMs: placement.setupStartMs,
      dragging: false,
      pointerX: event.clientX,
      pointerY: event.clientY,
      scroller,
      scrollLeft: scroller?.scrollLeft ?? 0,
      armed: false,
    };
  };
  // The drop snaps first to the preset's step, at or after now while the pointer is (ADR 0089),
  // then forward to working time in the preview. The pointer's travel counts the time area's
  // scroll since the press, so the preview follows an autoscroll under a pointer that stands still.
  const previewPointer = (current: NonNullable<typeof press.current>) => {
    const { scale: at, move: moving, nowMs } = latest.current;
    const scrolled = (current.scroller?.scrollLeft ?? 0) - current.scrollLeft;
    const dx = current.pointerX - current.clientX + scrolled;
    moving?.previewAt(pointerStart(at, at.instant(at.x(current.setupStartMs) + dx), nowMs));
  };
  // One frame of autoscroll (#899): near the left or right edge of the visible time area the view
  // scrolls, within the content it has, at a speed per time rather than per frame, and the preview
  // follows. The frames stop at the content's end, when the pointer leaves the margin, and when
  // the move ends: a drop, Escape or a lost capture. The range grows only after the drop (the
  // screen holds it), and the view does not scroll up or down: the block moves in time only, so a
  // vertical scroll would carry it out of view.
  const autoscroll = (nowMs: number) => {
    const current = press.current;
    if (current === undefined) return;
    current.frame = undefined;
    const { scroller, area } = current;
    const moving = latest.current.move?.store.get()?.state;
    if (!current.dragging || scroller === null || area === undefined) return;
    if (moving?.jobOrderId !== jobOrder.id || moving.source !== 'pointer') return;
    const { dx } = autoscrollStep({ x: current.pointerX, y: current.pointerY }, area);
    if (dx === 0) return;
    const elapsed =
      current.frameMs === undefined ? frameMs : Math.min(3 * frameMs, nowMs - current.frameMs);
    current.frameMs = nowMs;
    const before = scroller.scrollLeft;
    const end = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    if (dx > 0 ? before >= end : before <= 0) return;
    const scrollLeft = Math.max(0, Math.min(end, before + (dx * elapsed) / frameMs));
    scroller.scrollLeft = scrollLeft;
    // A browser that keeps the position, at a zoom with fractional pixels, has reached the end.
    if (scroller.scrollLeft === before && Math.abs(scrollLeft - before) >= 1) return;
    previewPointer(current);
    current.frame = requestAnimationFrame(autoscroll);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const current = press.current;
    if (current === undefined || move === undefined) return;
    const dx = event.clientX - current.clientX;
    if (!current.dragging) {
      if (Math.abs(dx) < dragThresholdPx) return;
      if (!move.begin(jobOrder.id, 'pointer')) {
        press.current = undefined;
        return;
      }
      current.dragging = true;
      // The area stays put during a drag, so it is measured once.
      current.area = current.scroller === null ? undefined : visibleAreaOf(current.scroller);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // A test browser without pointer capture still delivers the events to the block.
      }
    }
    current.pointerX = event.clientX;
    current.pointerY = event.clientY;
    previewPointer(current);
    if (current.area === undefined) return;
    // A drag that starts inside the margin scrolls only once the pointer has left it and come
    // back, so grabbing a block cut by an edge does not scroll against the drag.
    const step = autoscrollStep({ x: current.pointerX, y: current.pointerY }, current.area);
    if (step.dx === 0) current.armed = true;
    else if (current.armed && current.frame === undefined) {
      current.frameMs = undefined;
      current.frame = requestAnimationFrame(autoscroll);
    }
  };
  const endPress = (commit: boolean) => {
    const current = press.current;
    press.current = undefined;
    if (current?.frame !== undefined) cancelAnimationFrame(current.frame);
    if (current?.dragging !== true || move === undefined) return;
    dropped.current = true;
    if (commit) move.commit();
    else move.cancel();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (move === undefined) return;
    if (moving) {
      let handled = true;
      switch (event.key) {
        case 'ArrowLeft':
          move.stepTime(-1);
          break;
        case 'ArrowRight':
          move.stepTime(1);
          break;
        case 'ArrowUp':
          move.stepMachine(-1);
          break;
        case 'ArrowDown':
          move.stepMachine(1);
          break;
        case 'Enter':
          move.commit();
          break;
        case 'Escape':
          // Let the tooltip trigger close its card before cancelling a keyboard move (ADR 0021).
          if (inMoveMode && event.currentTarget.hasAttribute('data-open')) return;
          // Escape during a drag ends the press too, so its autoscroll stops and the click
          // after letting go selects nothing.
          if (press.current?.dragging === true) endPress(false);
          else move.cancel();
          break;
        default:
          handled = false;
      }
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.key === 'm' || event.key === 'M') {
      event.preventDefault();
      event.stopPropagation();
      move.begin(jobOrder.id, 'keyboard');
    }
  };
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              tabIndex={-1}
              {...attributes}
              aria-describedby={focused ? descriptionId : undefined}
              data-block={jobOrder.id}
              data-cell-focus
              data-states={states.map((state) => state.kind).join(' ') || undefined}
              data-selected={selected || undefined}
              data-move-mode={inMoveMode ? 'true' : undefined}
              onClick={(event) => {
                // The click after a drop reaches neither the block nor the row under it.
                if (dropped.current) {
                  dropped.current = false;
                  event.stopPropagation();
                  return;
                }
                onSelect();
              }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={() => endPress(true)}
              onPointerCancel={() => endPress(false)}
              // A capture lost without a pointerup, as when the window loses focus, ends the drag.
              onLostPointerCapture={() => endPress(false)}
              onKeyDown={onKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              className={cn(
                'absolute top-1.5 flex h-7 touch-none items-center gap-1.5 overflow-hidden rounded-sm border border-block-border text-start text-xs leading-4 text-palette-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                !outside && 'px-1.5',
                !outside && (short || conflict) && 'pe-5',
                selected && 'border-t-3 border-t-black',
                inDraft && 'border-3 border-double border-black',
                moving && 'border-dashed',
                // A dotted border is the finished cue at any width (ADR 0089).
                finished && 'border-dotted text-muted-foreground',
              )}
              data-finished={finished || undefined}
              style={{
                left: `${left}px`,
                width: `${width}px`,
                background: color,
              }}
            />
          }
        >
          {accessibleLabel}
          {finished && (
            // The order color as the leading edge; a child, so the focus ring still paints.
            <span
              aria-hidden
              data-finished-edge
              className="pointer-events-none absolute inset-y-0 start-0 z-[3] w-1"
              style={{ background: `var(--${order.color})` }}
            />
          )}
          {setupWidth > 0 && (
            <span
              aria-hidden
              data-setup
              className={cn(
                'pointer-events-none absolute inset-y-0 left-0',
                finished ? 'bg-background' : 'bg-setup-overlay',
              )}
              style={{ width: `${setupWidth}px` }}
            />
          )}
          {hollows.map((hollow) => (
            <span
              key={hollow.fromMs}
              aria-hidden
              data-hollow
              data-from-ms={hollow.fromMs}
              data-to-ms={hollow.toMs}
              className="absolute inset-y-0 z-[1] bg-lane"
              style={{ left: `${hollow.x}px`, width: `${hollow.w}px` }}
            />
          ))}
          {locked && (
            <span
              aria-hidden
              data-locked-outline
              className="pointer-events-none absolute inset-0.5 z-[3] border-2 border-current"
            />
          )}
          {/* The chain outline differs in shape from the locked one, dashed and further in, so the
              two read apart below compact density and a locked row on the chain keeps both. */}
          {onChain && (
            <span
              aria-hidden
              data-chain-outline
              className="pointer-events-none absolute inset-x-1.5 inset-y-1 z-[3] border border-dashed border-current dark:drop-shadow-[1px_1px_0_var(--foreground)]"
            />
          )}
          {conflict && (
            <span
              aria-hidden
              data-conflict-edge
              className="pointer-events-none absolute inset-y-0 right-0 z-[3] w-1.75"
              style={{
                // Black on the order fill, theme foreground on a hollow. Leave the gap visible.
                backgroundImage:
                  'repeating-linear-gradient(135deg, currentColor 0 2px, var(--foreground) 2px 4px, transparent 4px 8px)',
              }}
            />
          )}
          {short && width >= cueWidth && (
            // The material warning at the block's trailing edge (D3 block states), on a block wide
            // enough to hold it; the name, the tree badge and the hover card carry it on any block.
            <TriangleAlert
              aria-hidden
              data-material-cue
              className="absolute end-0.5 top-0.5 z-[3] size-3.5 rounded-sm bg-warning-subtle text-warning"
            />
          )}
          {!outside && (
            <span
              data-block-text
              className="relative z-[2] flex min-w-[min(100%,9ch)] items-center gap-1 truncate font-medium"
              style={{ background: color }}
            >
              {finished && (
                <CircleCheck aria-hidden data-finished-cue className="size-3.5 shrink-0" />
              )}
              {locked && <Lock aria-hidden className="size-3.5 shrink-0" />}
              {inDraft && <Pencil aria-hidden className="size-3.5 shrink-0" />}
              {late && <Clock aria-hidden className="size-3.5 shrink-0" />}
              <span data-block-line="1" className="truncate">
                {label}
              </span>
            </span>
          )}
          {/* Additional configured fields follow the number on the same line. */}
          {width >= blockDensity.full && (lines.second !== '' || lines.trailing.length > 0) && (
            <>
              <span
                data-block-line="2"
                data-block-text
                className="relative z-[2] min-w-0 truncate"
                style={{ background: color }}
              >
                {lines.inline.slice(1).map((field, index) => (
                  <span key={field.id}>
                    {index > 0 && ', '}
                    {field.id === 'article' ? article : field.text}
                  </span>
                ))}
              </span>
              {lines.trailing.length > 0 && (
                <span
                  data-block-text
                  className="relative z-[2] ms-auto flex min-w-0 max-w-1/2 gap-1.5 whitespace-nowrap"
                  style={{ background: color }}
                >
                  {lines.trailing.map((field) => (
                    <span key={field.id} data-block-trailing className="truncate font-semibold">
                      {field.text}
                    </span>
                  ))}
                </span>
              )}
            </>
          )}
        </TooltipTrigger>
        {/* The hover card is a tooltip (design IN1); the role is set here. */}
        <TooltipContent
          role="tooltip"
          side="bottom"
          align="start"
          className="max-w-none px-3 py-2.5"
        >
          <GanttHoverCard
            row={row}
            snapshot={snapshot}
            machineName={machineName}
            hoverIds={boardFields.hover}
            material={material ?? []}
          />
        </TooltipContent>
      </Tooltip>
      {outside && (
        <span
          aria-hidden
          data-outside-label={jobOrder.id}
          className="pointer-events-none absolute top-1.5 flex h-7 items-center whitespace-pre text-xs font-medium text-foreground"
          style={{ left: `${left + width + 6}px` }}
        >
          {late && <Clock className="size-3.5 text-late-foreground" />}
          {label}
        </span>
      )}
      {focused && (
        <GanttHoverFields
          order={row.order}
          id={descriptionId}
          hidden
          fields={hoverFields(
            row,
            snapshot,
            machineName,
            boardFields.hover,
            formats,
            material ?? [],
          )}
        />
      )}
    </>
  );
}

/**
 * The preview layer of a block during a move, the one part of the row that renders again on a
 * pointer move (#898): on the moving row the snapped span as an outline in the draft style, with
 * the tooltip that names the landing span, the release snap and the cascade count; on a row the
 * cascade would carry, its ghost span. Decorative: the step message and the block's name carry
 * the words.
 */
export function GanttMovePreview({ row }: { readonly row: JobOrderRow }) {
  const jobOrderId = row.jobOrder.id;
  const { scale, snapshot, move } = useGanttView();
  const formats = usePresentation();
  const preview = useMoveOf(move?.store, (each) =>
    each?.state.jobOrderId === jobOrderId ? each.preview : undefined,
  );
  const movedBy = useMoveOf(move?.store, (each) =>
    each?.state.jobOrderId === jobOrderId ? each.state.source : undefined,
  );
  const ghost = useMoveOf(move?.store, (each) => each?.preview?.ghosts.get(jobOrderId));
  const outline = useRef<HTMLSpanElement>(null);
  // The position the preview was last revealed at, so a preview over a new plan alone, without a
  // step, leaves the view where the planner put it.
  const revealed = useRef<string | undefined>(undefined);
  // A step in keyboard move mode past the visible edge scrolls the time area sideways until the
  // preview shows, past the sticky columns, keeping the focused block in view (#899). The grid
  // scrolls, not the row's time cell, which clips what overhangs it.
  useLayoutEffect(() => {
    if (movedBy !== 'keyboard' || preview === undefined) {
      revealed.current = undefined;
      return;
    }
    const at = `${preview.equipment} ${preview.span.setupStartMs}`;
    if (at === revealed.current) return;
    revealed.current = at;
    const element = outline.current;
    const scroller = element?.closest<HTMLElement>('[role="treegrid"]');
    if (element === null || element === undefined || scroller === null || scroller === undefined) {
      return;
    }
    const focused = scroller.querySelector(`[data-block="${jobOrderId}"]`);
    const delta = revealDelta(
      element.getBoundingClientRect(),
      visibleAreaOf(scroller),
      focused?.getBoundingClientRect(),
    );
    if (delta !== 0) scroller.scrollLeft += delta;
  }, [movedBy, preview, jobOrderId]);
  if (preview !== undefined) {
    const box = blockBox(scale, preview.span);
    return (
      <>
        <span
          ref={outline}
          aria-hidden
          data-move-preview={jobOrderId}
          data-from-ms={preview.span.setupStartMs}
          data-to-ms={preview.span.endMs}
          data-refused={preview.refused}
          className={cn(
            'pointer-events-none absolute top-1.5 z-[3] h-7 rounded-sm border-3 border-double border-foreground bg-foreground/10',
            // A refused move, such as one before now, outlines where it was asked for, dashed.
            preview.refused !== undefined && 'border-dashed',
          )}
          style={{ left: `${box.left}px`, width: `${box.width}px` }}
        />
        <span
          aria-hidden
          data-drag-tooltip
          className="pointer-events-none absolute bottom-0 z-[4] rounded-sm bg-popover px-1.5 py-0.5 font-mono text-tick whitespace-nowrap text-popover-foreground shadow-sm"
          style={{ left: `${box.left}px` }}
        >
          {tooltipText(preview, snapshot, formats)}
        </span>
      </>
    );
  }
  if (
    ghost === undefined ||
    ghost.setupStartMs >= scale.range.toMs ||
    (ghost.endMs <= scale.range.fromMs && ghost.setupStartMs < scale.range.fromMs)
  )
    return null;
  // A ghost span: where the cascade would put this row, in the draft style at reduced opacity.
  const color = row.jobOrder.status === 'finished' ? 'var(--muted)' : `var(--${row.order.color})`;
  const box = blockBox(scale, ghost);
  return (
    <span
      aria-hidden
      data-ghost={jobOrderId}
      data-from-ms={ghost.setupStartMs}
      data-to-ms={ghost.endMs}
      className="pointer-events-none absolute top-1.5 z-[3] h-7 rounded-sm border-3 border-double border-foreground opacity-45"
      style={{ left: `${box.left}px`, width: `${box.width}px`, background: color }}
    />
  );
}
