// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime, formatPlantTime } from '@northmes/contracts/format';
import { cn } from 'cn';
import { Info } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../../ui/primitives/tooltip.tsx';
import { type ShadedWindow, visibleShading } from '../../timeline/availability-shading.ts';
import type { TimeScale } from '../../timeline/time-scale.ts';
import { useGanttView } from './gantt-context.ts';

/** The height of the time header's two tiers, 48 px, in rem. */
export const timeHeaderHeightRem = 3;

/**
 * The time header (plan 18, Shared pieces): the top tier with the coarser cells of the zoom level,
 * the bottom tier with its finer cells (ADR 0089, Zoom levels), and the now label on the bottom
 * tier when now is in range.
 * Each cell starts at its first open segment and holds the longest label that fits it (ADR 0089,
 * Header tiers); the gaps are drawn first, so no gap covers a label. Each cell reads as its full
 * date to a screen reader, whichever label it shows (#902). The now label is the clock
 * alone, since the top tier names the day and the now marker's accessible text carries the date
 * and the time (#885).
 */
export function GanttTimeHeader({
  scale,
  nowMs,
}: {
  readonly scale: TimeScale;
  readonly nowMs: number;
}) {
  const { timeZone } = useGanttView();
  const nowVisible = nowMs >= scale.range.fromMs && nowMs < scale.range.toMs;
  return (
    <div
      role="columnheader"
      aria-label="Time"
      className="relative overflow-hidden"
      style={{ height: `${timeHeaderHeightRem}rem` }}
    >
      {scale.gaps.map((gap) => (
        <div
          key={gap.fromMs}
          aria-hidden
          data-header-gap
          className="absolute top-0 bottom-0 bg-off-time"
          style={{ left: `${gap.x}px`, width: `${gap.widthPx}px` }}
        />
      ))}
      {scale.ticks().map((tick) => (
        <div
          key={`${tick.tier}-${tick.ms}`}
          data-tier={tick.tier}
          // A plain join: the class merge of cn reads text-tick as a text color and would drop it
          // for text-muted-foreground, and the time scale fits each label at the tick size.
          className={`absolute border-s border-border whitespace-nowrap ${
            tick.tier === 'top'
              ? 'top-0 h-6 px-1.5 py-0.5 text-xs font-medium'
              : 'top-6 h-6 px-1 py-1 font-mono text-tick text-muted-foreground'
          }`}
          style={{ left: `${tick.x}px` }}
        >
          {/* The label that fits is for sight; a screen reader reads the full date (#902). */}
          <span aria-hidden data-tick-label>
            {tick.label}
          </span>
          <span className="sr-only">{tick.name}</span>
        </div>
      ))}
      {nowVisible && (
        <div
          aria-hidden
          className="absolute top-6.5 -translate-x-1/2 rounded-full bg-now px-1.5 font-mono text-tick whitespace-nowrap text-now-foreground"
          style={{ left: `${scale.x(nowMs)}px` }}
        >
          {formatPlantTime(nowMs, timeZone)}
        </div>
      )}
    </div>
  );
}

/**
 * The closed time of a row's calendar in the off-time token (plan 18, Shading and the shift
 * strip), each compressed window as a hatched gap when closed time is hidden, over the flat past
 * tone of the time before now (ADR 0089, Time before now). Only closures with a reason have
 * a hover and focus target.
 */
export function TimeCellShading({
  windows,
  scale,
  nowMs,
  boardFocus,
}: {
  /** The Gantt already wraps shading in a gridcell. The board gives each target its own. */
  readonly boardFocus?: (fromMs: number) => ClosureFocus;
  readonly windows: readonly ShadedWindow[];
  readonly scale: TimeScale;
  /** Now, from the snapshot's clock: the time before it takes the past tone. */
  readonly nowMs: number;
}) {
  const pastWidth =
    nowMs <= scale.range.fromMs
      ? 0
      : scale.x(Math.min(nowMs, scale.range.toMs)) - scale.x(scale.range.fromMs);
  return (
    <>
      {pastWidth > 0 && (
        <div
          aria-hidden
          data-past
          data-to-ms={nowMs}
          className="gantt-past absolute top-0 bottom-0"
          style={{ left: `${scale.x(scale.range.fromMs)}px`, width: `${pastWidth}px` }}
        />
      )}
      {windows.map((window) => {
        const visible = visibleShading(window, scale);
        if (!visible) return null;
        const { fromMs, toMs, left, right } = visible;
        // Overtime on another machine can split this row's night into several axis gaps.
        const gaps = scale.gaps.filter((each) => each.fromMs < toMs && each.toMs > fromMs);
        const gap = gaps.some((each) => each.fromMs <= fromMs && each.toMs >= toMs);
        return (
          <div
            key={window.fromMs}
            role={boardFocus && window.closures ? 'gridcell' : undefined}
            aria-hidden={window.closures === undefined}
            data-shading={gap ? 'gap' : 'closed'}
            data-from-ms={window.fromMs}
            data-to-ms={window.toMs}
            className={cn('absolute top-0 bottom-0', gap ? 'gantt-gap' : 'bg-off-time')}
            style={{ left: `${left}px`, width: `${right - left}px` }}
          >
            {!gap &&
              gaps.map((part) => (
                <span
                  key={part.fromMs}
                  aria-hidden
                  data-shading="gap"
                  data-from-ms={part.fromMs}
                  data-to-ms={part.toMs}
                  className="gantt-gap absolute inset-y-0"
                  style={{ left: part.x - left, width: part.widthPx }}
                />
              ))}
            {window.closures && (
              <ClosureInfo
                closures={window.closures}
                scale={scale}
                left={left}
                focus={boardFocus?.(window.fromMs)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

interface ClosureFocus {
  readonly 'data-board-focus': string;
  readonly tabIndex: number;
  readonly onFocus: () => void;
}

// One target per continuous closure, so overlapping reasons never cover one another.
// The target can grow beyond a compressed gap without changing the shaded interval.
function ClosureInfo({
  closures,
  scale,
  left,
  focus,
}: {
  focus: ClosureFocus | undefined;
  closures: NonNullable<ShadedWindow['closures']>;
  scale: TimeScale;
  left: number;
}) {
  const start = scale.x(Math.min(...closures.map((c) => c.fromMs)));
  const end = scale.x(Math.max(...closures.map((c) => c.toMs)));
  const label = closures
    .map(
      ({ fromMs, toMs, reason }) =>
        `Non-working: ${reason}, ${formatPlantDateTime(fromMs, scale.timeZone)} to ${formatPlantDateTime(toMs, scale.timeZone)}`,
    )
    .join('; ');
  return (
    <Tooltip>
      <TooltipTrigger
        {...focus}
        type="button"
        onClick={(event) => event.stopPropagation()}
        aria-label={label}
        className="absolute top-1/2 z-[11] flex min-h-(--nm-target-min) min-w-(--nm-target-min) -translate-x-1/2 -translate-y-1/2 cursor-help items-center justify-center"
        style={{ left: (start + end) / 2 - left, width: end - start }}
      >
        <Info aria-hidden className="size-4 rounded-full bg-card text-foreground" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * A summary bar (plan 18, Additions the core needs): one bar from the earliest start to the latest
 * end of a row's children, in the order color at reduced opacity with the 1 px block border, no
 * text, never a move target. The cell that holds it carries its name.
 */
export function SummaryBar({
  span,
  scale,
  color,
  run = false,
}: {
  readonly span: { readonly fromMs: number; readonly toMs: number };
  readonly scale: TimeScale;
  readonly color: string;
  /** The run cue (plan 18, Runs): a doubled left edge, so a run reads apart from an order in forced colors too. */
  readonly run?: boolean;
}) {
  const left = scale.x(span.fromMs);
  const width = Math.max(2, scale.x(span.toMs) - left);
  return (
    <div
      aria-hidden
      data-summary-bar
      data-run={run || undefined}
      className={cn(
        'absolute top-2.5 h-4 border border-block-border opacity-55',
        run && 'border-s-4',
      )}
      style={{
        left: `${left}px`,
        width: `${width}px`,
        background: `var(--${color})`,
        // Tailwind has no side variant of the border style, so the run cue's double edge is inline.
        ...(run && { borderInlineStartStyle: 'double' }),
      }}
    />
  );
}
