// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { usePresentation } from '@northmes/ui';
import { cn } from 'cn';
import { useLayoutEffect, useRef } from 'react';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { type MovePreview, tooltipText } from '../../screens/gantt/gantt-move.ts';
import { revealDelta, visibleAreaOf } from '../../timeline/autoscroll.ts';
import type { TimeScale } from '../../timeline/time-scale.ts';

/** The landing span and its label. The step announcement carries the same times (ADR 0021). */
export function MoveOutline({
  preview,
  scale,
  snapshot,
  keyboard,
  shaded = false,
}: {
  readonly preview: MovePreview;
  readonly scale: TimeScale;
  readonly snapshot: GanttSnapshot;
  readonly keyboard: boolean;
  readonly shaded?: boolean;
}) {
  const formats = usePresentation();
  const left = scale.x(preview.span.setupStartMs);
  const text = tooltipText(preview, snapshot, formats);
  const outline = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  // Only a keyboard step may scroll. Refreshing the plan or scrolling by hand leaves the
  // planner's position alone, and pointer drags have their own edge scrolling.
  const step = keyboard ? `${preview.equipment} ${preview.span.setupStartMs}` : undefined;
  useLayoutEffect(() => {
    const target = outline.current;
    const grid = target?.closest<HTMLElement>('[role="grid"], [role="treegrid"]');
    if (!step || !target || !grid) return;
    const delta = revealDelta(
      target.getBoundingClientRect(),
      visibleAreaOf(grid),
      grid.querySelector('[data-move-mode="true"]')?.getBoundingClientRect(),
    );
    if (delta !== 0) grid.scrollLeft += delta;
  }, [step]);

  // A fixed label can wrap outside the clipped time cell. Keep it between the pinned columns
  // and the far edge, above the moving block where its focus ring and hover card stay clear.
  useLayoutEffect(() => {
    const target = outline.current;
    const tip = label.current;
    const grid = target?.closest<HTMLElement>('[role="grid"], [role="treegrid"]');
    if (!keyboard || !target || !tip || !grid) return;
    const place = () => {
      const area = visibleAreaOf(grid);
      const box = target.getBoundingClientRect();
      const focus = grid.querySelector('[data-move-mode="true"]')?.getBoundingClientRect() ?? box;
      tip.style.maxWidth = `${Math.max(0, area.right - area.left)}px`;
      const { width, height } = tip.getBoundingClientRect();
      tip.style.left = `${Math.max(area.left, Math.min(box.left, area.right - width))}px`;
      const above = focus.top - height - 4;
      const below = focus.bottom + 4;
      const cardAbove = document.querySelector('[role="tooltip"][data-side="top"]');
      const top = above < area.top || (cardAbove && below + height <= area.bottom) ? below : above;
      tip.style.top = `${Math.max(area.top, Math.min(top, area.bottom - height))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(grid);
    observer.observe(tip);
    window.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', place, true);
    };
  }, [keyboard, left, text]);
  return (
    <>
      <span
        ref={outline}
        aria-hidden
        data-move-preview={preview.jobOrderId}
        data-from-ms={preview.span.setupStartMs}
        data-to-ms={preview.span.endMs}
        data-refused={preview.refused}
        className={cn(
          'pointer-events-none absolute top-1.5 z-[3] h-7 rounded-sm border-3 border-double border-foreground',
          shaded && 'bg-foreground/10',
          preview.refused !== undefined && 'border-dashed',
        )}
        style={{ left: `${left}px`, width: `${Math.max(2, scale.x(preview.span.endMs) - left)}px` }}
      />
      <span
        key={keyboard ? 'keyboard' : 'pointer'}
        ref={label}
        aria-hidden
        data-drag-tooltip
        className={`pointer-events-none rounded-sm bg-popover px-1.5 py-0.5 font-mono text-tick text-popover-foreground shadow-sm ${keyboard ? 'fixed z-30 w-max wrap-anywhere' : 'absolute bottom-0 z-[4] whitespace-nowrap'}`}
        style={keyboard ? undefined : { left: `${left}px` }}
      >
        {text}
      </span>
    </>
  );
}
