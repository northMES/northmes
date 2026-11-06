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

/** The icon colour of each tone, read from data-tone, so the attribute a test reads is what draws it. */
const tones =
  'data-[tone=neutral]:text-muted-foreground data-[tone=info]:text-info data-[tone=warning]:text-warning';

export interface IconMarkProps {
  readonly icon: LucideIcon;
  /** The mark in words: its accessible name and the title of its popover, such as "From the ERP". */
  readonly label: string;
  /** Why the mark is there and what to do about it, shown under the label when the mark opens. */
  readonly reason?: ReactNode;
  readonly tone?: IconMarkTone;
}

/**
 * A mark beside a value that says something about it with an icon alone, such as the lock on a
 * value the ERP owns. Hovering, clicking or tapping it opens its label and reason, and a screen
 * reader names it by its label. It is a popover rather than a tooltip, so touch and keyboard users
 * reach the reason too (WCAG 1.4.13); the button is 24 pixels square (WCAG 2.5.8).
 */
export function IconMark({ icon: Icon, label, reason, tone = 'neutral' }: IconMarkProps) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        data-tone={tone}
        className={cn(
          '-my-1 inline-flex size-6 shrink-0 cursor-help items-center justify-center rounded-sm align-middle outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
          tones,
        )}
      >
        <Icon aria-hidden className="size-3.5" />
        <span className="sr-only">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-auto max-w-xs gap-1">
        <PopoverTitle className="text-sm">{label}</PopoverTitle>
        {reason !== undefined && (
          <PopoverDescription className="text-xs">{reason}</PopoverDescription>
        )}
      </PopoverContent>
    </Popover>
  );
}
