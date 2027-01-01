// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { usePresentation } from '@northmes/ui';
import { cn } from 'cn';
import { useLayoutEffect, useRef } from 'react';
import type { GanttSnapshot } from '../../gantt-data.ts';
import { type MovePreview, tooltipText } from '../../screens/gantt/gantt-move.ts';
import { revealDelta, type VisibleArea, visibleAreaOf } from '../../timeline/autoscroll.ts';
import type { TimeScale } from '../../timeline/time-scale.ts';

// Try either side of focus, then the far side of the hover card or zoom buttons. At 320 by
// 640 the card can fill the treegrid above focus and the zoom buttons the space below it.
// In that case the label may sit above the grid, still aligned with the time column.
function labelTop(
  area: VisibleArea,
  gridTop: number,
  left: number,
  width: number,
  height: number,
  focus: DOMRect,
  card?: DOMRect,
  zoom?: DOMRect,
) {
  const obstacles = [card, zoom].filter(
    (box): box is DOMRect => box !== undefined && box.right > left && box.left < left + width,
  );
  const aboveGrid = gridTop - height - 8;
  const positions = [
    focus.top - height - 4,
    focus.bottom + 4,
    ...obstacles.flatMap((box) => [box.top - height - 8, box.bottom + 8]),
    area.top,
    area.bottom - height,
    aboveGrid,
    4,
    window.innerHeight - height - 4,
  ];
  const clear = positions.filter(
    (top) =>
      top >= 0 &&
      top + height <= window.innerHeight &&
      // The sticky header and any pinned rows occupy the strip above the time area.
      (top >= area.top || top + height <= gridTop) &&
      (top + height <= focus.top - 4 || top >= focus.bottom + 4) &&
      obstacles.every((box) => top + height <= box.top || top >= box.bottom),
  );
  return (
    clear.find((top) => top >= area.top && top + height <= area.bottom) ??
    clear[0] ??
    (aboveGrid >= 0 ? aboveGrid : area.top)
  );
}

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

  // A fixed label can wrap outside the clipped time cell. Only measure the moving block's
  // own card: the portal can still contain a previous block's tooltip during its exit.
  useLayoutEffect(() => {
    const target = outline.current;
    const tip = label.current;
    const grid = target?.closest<HTMLElement>('[role="grid"], [role="treegrid"]');
    if (!keyboard || !target || !tip || !grid) return;
    const pane = grid.querySelector('[data-tree-pane], [role="columnheader"]');
    const zoom = grid.parentElement?.querySelector('[data-zoom-band]');
    const selector = `[data-move-card="${CSS.escape(preview.jobOrderId)}"]:not([hidden],[data-closed])`;
    const activeCard = () => document.querySelector<HTMLElement>(selector);
    const place = () => {
      const area = visibleAreaOf(grid);
      const box = target.getBoundingClientRect();
      const focus = grid.querySelector('[data-move-mode="true"]')?.getBoundingClientRect() ?? box;
      tip.style.maxWidth = `${Math.max(0, area.right - area.left)}px`;
      const { width, height } = tip.getBoundingClientRect();
      const x = Math.max(area.left, Math.min(box.left, area.right - width));
      tip.style.left = `${x}px`;
      const card = activeCard();
      const style = card && getComputedStyle(card);
      const bounds =
        style?.visibility === 'visible' && style.opacity !== '0'
          ? card?.getBoundingClientRect()
          : undefined;
      const top = labelTop(
        area,
        grid.getBoundingClientRect().top,
        x,
        width,
        height,
        focus,
        bounds,
        zoom?.getBoundingClientRect(),
      );
      tip.style.top = `${top}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(grid);
    observer.observe(tip);
    if (pane) observer.observe(pane);
    if (zoom) observer.observe(zoom);
    const card = activeCard();
    const position = new MutationObserver(place);
    if (card) {
      observer.observe(card);
      position.observe(card, {
        attributes: true,
        attributeFilter: ['style', 'data-side', 'hidden', 'data-closed'],
      });
    }
    // The opening animation scales the card without changing its layout size.
    const onAnimationEnd = (event: AnimationEvent) => {
      if (event.target instanceof Element && event.target.matches(selector)) place();
    };
    window.addEventListener('animationend', onAnimationEnd, true);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      observer.disconnect();
      position.disconnect();
      window.removeEventListener('animationend', onAnimationEnd, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [keyboard, left, text, preview.jobOrderId]);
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
