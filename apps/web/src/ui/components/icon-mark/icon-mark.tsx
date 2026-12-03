// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cn } from 'cn';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '../../primitives/popover.tsx';

/** The colour of the icon: muted for a plain fact, info for a planner's value, warning for a call to act. */
export type IconMarkTone = 'neutral' | 'info' | 'warning';

/**
 * The icon colour of each tone, read from data-mark-tone, so the attribute a test reads is what
 * draws it (the design-rules spec ties each to its token).
 */
const tones =
  'data-[mark-tone=neutral]:text-muted-foreground data-[mark-tone=info]:text-info data-[mark-tone=warning]:text-warning';

export interface IconMarkProps {
  readonly icon: LucideIcon;
  /** The mark in words: its accessible name and the title of its popover, such as "From the ERP". */
  readonly label: string;
  /** Why the mark is there and what to do about it, shown under the label when the mark opens. */
  readonly reason?: ReactNode;
  readonly tone?: IconMarkTone;
}

/**
 * A mark beside a value that says something about it with an icon alone, such as the lock icon on
 * a value the ERP owns. Hovering, clicking, tapping or pressing Enter on it opens its label and
 * reason, and a screen reader names it by its label. It is a popover rather than a tooltip, so
 * touch and keyboard users reach the reason too (WCAG 1.4.13). The button is --nm-target-min
 * square (WCAG 2.5.8), with negative margins that keep the line height of the text beside it, and
 * it takes the D1 two-tone focus ring from app.css.
 */
export function IconMark({ icon: Icon, label, reason, tone = 'neutral' }: IconMarkProps) {
  const hasReason = reason !== undefined && reason !== null && reason !== '';
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        data-mark-tone={tone}
        className={cn(
          'my-[calc((1em_-_var(--nm-target-min))/2)] inline-flex size-(--nm-target-min) shrink-0 cursor-help items-center justify-center rounded-sm align-middle hover:bg-muted',
          tones,
        )}
      >
        <Icon aria-hidden className="size-3.5" />
        <span className="sr-only">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-auto max-w-xs gap-1">
        <PopoverTitle className="text-sm">{label}</PopoverTitle>
        {hasReason && <PopoverDescription className="text-xs">{reason}</PopoverDescription>}
      </PopoverContent>
    </Popover>
  );
}
