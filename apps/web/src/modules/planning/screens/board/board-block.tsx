// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { usePresentation } from '@northmes/ui';
import { cn } from 'cn';
import {
  CircleCheck,
  Clock,
  ClockAlert,
  Lock,
  type LucideIcon,
  Pencil,
  Play,
  UserPen,
} from 'lucide-react';
import {
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  useLayoutEffect,
  useRef,
} from 'react';
import { announce } from '../../../../ui/lib/announce.ts';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../ui/primitives/tooltip.tsx';
import { blockDensity, blockLines, boardQuantity, boardSpan } from '../../board-fields.ts';
import { BoardArticle } from '../../components/board-article/index.ts';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { orderNumbersText } from '../../gantt-draft.ts';
import { useMoveOf } from '../../move-store.ts';
import { reservationText } from '../../reservation-text.ts';
import { useGanttView } from '../gantt/gantt-context.ts';
import { pointerStart } from '../gantt/gantt-move.ts';
import type { JobOrderRow } from '../gantt/gantt-rows.ts';
import { type BoardBlockState, boardBlockStates, borderMarkerOf } from './board-block-states.ts';
import { outsideLabelWidth } from './board-cells.ts';
import { BoardHoverCard } from './board-hover-card.tsx';

/** The pointer travel from which a press is a drag, not a click. */
const dragThresholdPx = 3;

/** The machine of the board row under a point of the viewport, by its row's data-machine. */
function machineAt(clientX: number, clientY: number): string | undefined {
  if (typeof document.elementsFromPoint !== 'function') return undefined;
  for (const element of document.elementsFromPoint(clientX, clientY)) {
    const code = element.closest<HTMLElement>('[data-machine]')?.dataset.machine;
    if (code !== undefined) return code;
  }
  return undefined;
}

/** The icon of each state at the block's trailing edge (design D3, BO12); a conflict draws a stripe. */
const stateIcons: Partial<Record<BoardBlockState['kind'], LucideIcon>> = {
  locked: Lock,
  held: UserPen,
  draft: Pencil,
  started: Play,
  finished: CircleCheck,
  late: Clock,
  overdue: ClockAlert,
};

/** The border marker's line style (design D3, BO12): solid inside for locked, dashed, double. */
const markerClasses = {
  locked: 'inset-0.5 border-2 border-solid',
  held: 'inset-0 border-2 border-dashed',
  draft: 'inset-0 border-3 border-double',
} as const;

/**
 * One job order on its machine row (plan 07, Grid semantics and focus, Block states; design D3,
 * BO12): a gridcell from setup start to end in the order color, its accessible name built through
 * aria-labelledby from the job number and article and a hidden span with the quantity,
 * the machine, the times and the state words, so the article can carry its own language once the data names it. Each state
 * shows as an icon at the trailing edge, one border marker and, for a conflict, a striped edge, in
 * the block's text color. Under 66 px the label moves into the gap after the block if it fits.
 * The name keeps every word. The block holds no interactive element. The job orders of
 * the selected order carry aria-selected and the 3 px bar on top, apart from the focus ring.
 */
export function BoardBlock({
  row,
  left,
  width,
  labelEnd,
  labelStart,
  snapshot,
  machine,
  focusable,
  selected,
  onFocus,
  onSelect,
  onOpenDetails,
  onMenu,
}: {
  readonly row: JobOrderRow;
  /** Where the block starts on the time axis and how wide it is, in px, from its cell. */
  readonly left: number;
  readonly width: number;
  /** The next block or cluster's left edge, or the end of the lane. */
  readonly labelEnd?: number;
  readonly labelStart?: number;
  readonly snapshot: GanttSnapshot;
  readonly machine: string;
  /** Whether the block holds the grid's one Tab stop. */
  readonly focusable: boolean;
  /** Whether the block's order is the selected one, which draws the 3 px bar on top. */
  readonly selected: boolean;
  readonly onFocus: (event: FocusEvent<HTMLDivElement>) => void;
  /** A click or Space selects the block's order; M enters keyboard move mode. */
  readonly onSelect: () => void;
  /**
   * A double click or Enter opens the block's Details, which selects its order too; a single
   * click only selects, as on the Gantt (#886).
   */
  readonly onOpenDetails: () => void;
  /** Shift+F10, the context menu key or a right click opens the block menu at the block. */
  readonly onMenu: (anchor: HTMLElement) => void;
}) {
  const formats = usePresentation();
  const { draftRowIds, move, scale, machineName: machineNameOf, boardFields } = useGanttView();
  // The press in progress: where it started, whether it has become a drag, and the machine under
  // the pointer that the operation may not use, which refuses the drop.
  const press = useRef<
    | {
        clientX: number;
        clientY: number;
        setupStartMs: number;
        dragging: boolean;
        refusedOn?: string;
      }
    | undefined
  >(undefined);
  // The click the browser fires after a drop is not a selection.
  const dropped = useRef(false);
  // Whether a press of the current click sequence ended a drag: the dblclick that follows a drop
  // on the second press opens nothing (#886).
  const sequenceDragged = useRef(false);
  const { jobOrder, order } = row;
  const movedBy = useMoveOf(move?.store, (each) =>
    each?.state.jobOrderId === jobOrder.id ? each.state.source : undefined,
  );
  const moving = movedBy !== undefined;
  const inMoveMode = movedBy === 'keyboard';
  // The block whose cursor says not-allowed while a drag is over a machine the operation may not
  // use (#944). Set on the element, so a pointer move renders nothing; any end of the move clears it.
  const refusedCursor = useRef<HTMLElement | undefined>(undefined);
  // Clear during layout: a deferred effect from the idle render can run after the next drag starts.
  useLayoutEffect(() => {
    if (moving || refusedCursor.current === undefined) return;
    refusedCursor.current.style.cursor = '';
    refusedCursor.current = undefined;
  }, [moving]);
  const placement = jobOrder.placement;
  if (placement === undefined) return null;
  const timeZone = snapshot.plant.timeZone;
  const states = boardBlockStates(row, snapshot, formats, {
    inDraft: draftRowIds?.has(jobOrder.id),
  });
  // Keyboard move mode (plan 07, Moving without dragging): M on the focused block enters it; Left
  // and Right step one snap, Up and Down the allowed machines, Enter commits to the draft and
  // Escape cancels. The keys stay with the block while it moves, so the grid's arrows wait.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (move !== undefined && moving) {
      const step = {
        ArrowLeft: () => move.stepTime(-1),
        ArrowRight: () => move.stepTime(1),
        ArrowUp: () => move.stepMachine(-1),
        ArrowDown: () => move.stepMachine(1),
        Enter: () => move.commit(),
        Escape: () => {
          // The click the browser fires when the cancelled drag lets go is not a selection.
          if (press.current?.dragging === true) dropped.current = true;
          press.current = undefined;
          move.cancel();
        },
        // The keys that would move focus off the moving block wait until the move ends.
        Home: () => {},
        End: () => {},
        PageUp: () => {},
        PageDown: () => {},
        ' ': () => {},
      }[event.key];
      if (step === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      step();
      return;
    }
    if (move !== undefined && (event.key === 'm' || event.key === 'M')) {
      event.preventDefault();
      event.stopPropagation();
      move.begin(jobOrder.id, 'keyboard');
      return;
    }
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      onMenu(event.currentTarget);
      return;
    }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (event.key === 'Enter') onOpenDetails();
    else onSelect();
  };
  const marker = borderMarkerOf(states);
  const conflict = states.some((state) => state.kind === 'conflict');
  const finished = states.some((state) => state.kind === 'finished');
  const icons = states.flatMap((state) => {
    const icon = stateIcons[state.kind];
    return icon === undefined ? [] : [{ kind: state.kind, icon }];
  });
  // A pointer drag (plan 07, Moving without dragging; design D3, IN4 and IN5): past 3 px in any
  // direction the press becomes a move, the preview follows the snapped drop on the machine under
  // the pointer, and pointer up commits it. Over a machine the operation may not use, the preview
  // keeps the last allowed machine and the drop is refused with the machines it may use.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || move === undefined) return;
    press.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      setupStartMs: placement.setupStartMs,
      dragging: false,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = press.current;
    if (current === undefined || move === undefined) return;
    const dx = event.clientX - current.clientX;
    if (!current.dragging) {
      if (Math.hypot(dx, event.clientY - current.clientY) < dragThresholdPx) return;
      if (!move.begin(jobOrder.id, 'pointer')) {
        press.current = undefined;
        return;
      }
      current.dragging = true;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // A test browser without pointer capture still delivers the events to the block.
      }
    }
    const target = machineAt(event.clientX, event.clientY);
    const allowed = target === undefined || row.operation.allowedEquipment.includes(target);
    current.refusedOn = allowed ? undefined : target;
    event.currentTarget.style.cursor = allowed ? '' : 'not-allowed';
    refusedCursor.current = allowed ? undefined : event.currentTarget;
    move.previewAt(
      pointerStart(scale, scale.instant(scale.x(current.setupStartMs) + dx), snapshot.nowMs),
      allowed ? target : undefined,
    );
  };
  const endPress = (commit: boolean) => {
    const current = press.current;
    press.current = undefined;
    if (current?.dragging !== true || move === undefined) return;
    dropped.current = true;
    // A touch drag ends without a click, so the next tap on the block selects again.
    setTimeout(() => {
      dropped.current = false;
    }, 0);
    if (!commit) {
      move.cancel();
    } else if (current.refusedOn !== undefined) {
      move.cancel({ announce: false });
      const allowed = row.operation.allowedEquipment.map((code) => machineNameOf(code));
      announce(
        `Cannot move ${jobOrder.displayNumber}: not allowed on ${machineNameOf(current.refusedOn)}. This operation runs on ${orderNumbersText(allowed)}.`,
      );
    } else {
      move.commit();
    }
  };
  const id = `board-block-${jobOrder.id}`;
  const lines = blockLines(boardFields.block, row, snapshot, machineNameOf, 'board', formats);
  const inline = width >= blockDensity.full ? lines.inline : lines.inline.slice(0, 1);
  const articleIndex = inline.findIndex((field) => field.id === 'article');
  const labelLeft = labelStart ?? left + width + 6;
  const labelWidth = outsideLabelWidth(width, labelLeft, labelEnd ?? scale.widthPx);
  const setupWidth = jobOrder.plannedSetupS > 0 ? scale.x(placement.runStartMs) - left : 0;
  const facts = [
    boardQuantity(jobOrder, formats),
    machine,
    boardSpan(placement, snapshot, formats),
    ...(jobOrder.reservedByMe && jobOrder.takenAt
      ? [`Soft lock: ${reservationText(jobOrder, timeZone, formats)}`]
      : []),
    ...states.map((state) => state.text),
    ...lines.extraNames,
  ].join(', ');
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div
            role="gridcell"
            tabIndex={focusable ? 0 : -1}
            data-job-order={jobOrder.displayNumber}
            data-board-focus={jobOrder.id}
            data-states={states.map((state) => state.kind).join(' ') || undefined}
            data-move-mode={inMoveMode ? 'true' : undefined}
            aria-selected={selected}
            aria-labelledby={`${id}-number ${id}-article ${id}-facts`}
            onFocus={onFocus}
            onClick={(event) => {
              // A click's detail counts the presses of its sequence; the first one starts anew.
              sequenceDragged.current =
                dropped.current || (event.detail > 1 && sequenceDragged.current);
              // The click after a drop is not a selection.
              if (dropped.current) {
                dropped.current = false;
                event.stopPropagation();
                return;
              }
              onSelect();
            }}
            // The block holds no control, and its hover card is a React sibling of the block, not
            // a child, so no double click bubbles in from either.
            onDoubleClick={() => {
              if (!sequenceDragged.current) onOpenDetails();
            }}
            onContextMenu={(event) => {
              event.preventDefault();
              onMenu(event.currentTarget);
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={() => endPress(true)}
            onPointerCancel={() => endPress(false)}
            onKeyDown={onKeyDown}
            onBlur={() => {
              // Focus that leaves a block in keyboard move mode ends the move without a change.
              if (inMoveMode) move?.cancel({ refocus: false });
            }}
            className={cn(
              'absolute top-1.5 flex h-7 min-h-(--nm-target-min) touch-none items-center overflow-hidden rounded-sm border select-none border-block-border px-1.5 text-start text-xs leading-4 text-palette-foreground focus-visible:z-10',
              // The origin of a move keeps its text at full contrast (WCAG 1.4.3): a dashed
              // border marks it, not a dimmed fill (design D3, IN4, the origin slot).
              moving && 'border-2 border-dashed border-foreground',
              // A finished job order is drawn muted with a dotted border, a cue at any width
              // (ADR 0089, Time before now); an overdue one keeps its color.
              finished && 'border-dotted text-muted-foreground',
            )}
            style={{
              left: `${left}px`,
              width: `${width}px`,
              background: finished ? 'var(--muted)' : `var(--${order.color})`,
            }}
          />
        }
      >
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
        {finished && (
          // The order color as the leading edge; a child, so the focus ring still paints.
          <span
            aria-hidden
            data-finished-edge
            className="pointer-events-none absolute inset-y-0 start-0 w-1"
            style={{ background: `var(--${order.color})` }}
          />
        )}
        {selected && (
          <span
            aria-hidden
            data-selection-bar
            className="pointer-events-none absolute inset-x-0 top-0 h-0.75 bg-foreground"
          />
        )}
        {marker !== undefined && (
          <span
            aria-hidden
            data-marker={marker}
            className={cn('pointer-events-none absolute border-current', markerClasses[marker])}
          />
        )}
        {conflict && (
          <span
            aria-hidden
            data-conflict-edge
            className="pointer-events-none absolute inset-y-0 end-0 w-1.75"
            style={{
              background:
                'repeating-linear-gradient(135deg, currentColor 0 3px, transparent 3px 6px)',
            }}
          />
        )}
        <span
          className={cn(
            'relative flex w-full items-center gap-0.5',
            width < blockDensity.compact && 'sr-only',
            conflict && 'pe-2',
          )}
        >
          <span id={`${id}-number`} className="min-w-[min(9ch,50%)] truncate font-mono font-medium">
            {jobOrder.displayNumber}
          </span>
          {articleIndex < 0 && (
            <span id={`${id}-article`} className="sr-only">
              <BoardArticle order={order} />,
            </span>
          )}
          <span className="min-w-0 flex-1 truncate">
            {inline.map((field, index) => (
              <span key={field.id}>
                {index === 0 ? '' : index === 1 ? ' ' : ', '}
                {index === articleIndex ? (
                  <span id={`${id}-article`}>
                    <BoardArticle order={order} />
                    <span className="sr-only">,</span>
                  </span>
                ) : (
                  <span aria-hidden>{field.text}</span>
                )}
              </span>
            ))}
          </span>
          {icons.length > 0 && (
            <span
              aria-hidden
              className="ms-auto flex max-w-[calc(50%-0.25rem)] shrink-0 items-center gap-0.5"
            >
              {icons.map(({ kind, icon: Icon }) => (
                <Icon key={kind} data-state-icon={kind} className="size-3.5 min-w-0" />
              ))}
            </span>
          )}
          {width >= blockDensity.full &&
            lines.trailing.map((field) => (
              <span
                key={field.id}
                aria-hidden
                data-block-trailing
                className="max-w-1/2 truncate font-semibold"
              >
                {field.text}
              </span>
            ))}
        </span>
        <span id={`${id}-facts`} className="sr-only">
          {facts}
        </span>
      </TooltipTrigger>
      {labelWidth > 0 && (
        <span
          aria-hidden
          data-outside-label={jobOrder.id}
          className="pointer-events-none absolute top-1.5 h-7 truncate text-xs leading-7 font-medium text-foreground"
          style={{ left: `${labelLeft}px`, maxWidth: `${labelWidth}px` }}
        >
          <span className="font-mono">{jobOrder.displayNumber}</span>{' '}
          {lines.inline[0]?.id === 'article' ? <BoardArticle order={order} /> : lines.first}
        </span>
      )}
      {/* The board's hover card is a tooltip, as the Gantt's; the role is set here. */}
      <TooltipContent
        role="tooltip"
        data-move-card={inMoveMode ? jobOrder.id : undefined}
        side="bottom"
        align="start"
        className="max-w-none px-3 py-2.5"
      >
        <BoardHoverCard
          row={row}
          snapshot={snapshot}
          machine={machine}
          states={states}
          hoverIds={boardFields.exampleCard ? undefined : boardFields.hover}
        />
      </TooltipContent>
    </Tooltip>
  );
}
