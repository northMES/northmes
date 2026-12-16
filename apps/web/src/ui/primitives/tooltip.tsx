'use client';

import {
  TooltipArrow as TooltipArrowPart,
  TooltipContent as TooltipContentPart,
  Tooltip as TooltipPart,
  TooltipTrigger as TooltipTriggerPart,
} from '@ui-sdk/react/tooltip';
import { cn } from 'cn';
import * as React from 'react';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';

// The delay of the tooltips inside a TooltipProvider, as Base UI's provider gave them.
const ProviderDelay = React.createContext<number | undefined>(undefined);

type OpenChangeDetails = { reason?: string; cancel?: () => void };

// What the tooltip shares with its trigger and content: whether its content is on the page (from
// the start of an open to the end of a close, its exit animation included), how the content's
// hidden reaches it, and the trigger's focus, blur, pointer-leave and Escape handling.
const Presence = React.createContext<{
  awake: boolean;
  present: boolean;
  open: boolean;
  setHidden: (hidden: boolean) => void;
  change: (open: boolean, details?: OpenChangeDetails) => void;
  focusTrigger: (trigger: HTMLElement) => void;
  releaseBlock: () => void;
}>({
  awake: false,
  present: false,
  open: false,
  setHidden: () => {},
  change: () => {},
  focusTrigger: () => {},
  releaseBlock: () => {},
});

// The trigger that has focus, so a window blur can block its tooltip's next focus opening, as Base
// UI's useFocus did: one listener for the page, not one per tooltip.
const focusBlocks = new WeakMap<Element, () => void>();
let windowBlurListening = false;
function listenForWindowBlur() {
  if (windowBlurListening || typeof window === 'undefined') return;
  windowBlurListening = true;
  window.addEventListener('blur', () => {
    if (document.activeElement) focusBlocks.get(document.activeElement)?.();
  });
}

type TooltipProviderProps = {
  /** Milliseconds the pointer rests on a trigger before its tooltip opens. Default 0. */
  delay?: number;
  children?: React.ReactNode;
};

// UI SDK groups tooltips without a provider; the provider only gives its tooltips a delay.
function TooltipProvider({ delay = 0, children }: TooltipProviderProps) {
  return <ProviderDelay.Provider value={delay}>{children}</ProviderDelay.Provider>;
}

type TooltipProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  /** Milliseconds the pointer rests on the trigger before the tooltip opens. Default 600. */
  delay?: number;
  /** Milliseconds before the tooltip closes once the pointer leaves. Default 0. */
  closeDelay?: number;
  disabled?: boolean;
  children?: React.ReactNode;
};

// UI SDK lets a tooltip sleep, with no live instance until its trigger is hovered or focused, only
// while its open is not controlled. A tooltip here passes open only once it has opened, or when its
// caller controls it, and renders no content element until then, so the blocks of a board that
// nobody hovers put nothing in the body. Once awake it stays controlled, so a close of ours
// (Escape, hidden content) closes UI SDK's part too.
//
// A focus opening is blocked as Base UI's useFocus blocked it: after the trigger's press or Escape
// closed the tooltip, and after the window lost focus while the trigger had it and the tooltip was
// closed. The block ends when the pointer leaves the trigger or focus leaves it.
function Tooltip({
  open,
  defaultOpen = false,
  onOpenChange,
  onOpenChangeComplete,
  delay,
  closeDelay,
  disabled,
  children,
}: TooltipProps) {
  const providerDelay = React.useContext(ProviderDelay);
  const [openState, setOpenState] = React.useState(defaultOpen);
  const [hidden, setHidden] = React.useState(false);
  const off = disabled === true || hidden;
  const wanted = open ?? openState;
  const isOpen = wanted && !off;
  const [awake, setAwake] = React.useState(open !== undefined || defaultOpen);
  if (open !== undefined && !awake) setAwake(true);
  // The children stay on the page from an open, by the caller or by the tooltip, until the close's
  // exit ends.
  const [present, setPresent] = React.useState(isOpen);
  if (isOpen && !present) setPresent(true);

  const latest = React.useRef({ wanted, off, onOpenChange });
  React.useLayoutEffect(() => {
    latest.current = { wanted, off, onOpenChange };
  });
  const blocked = React.useRef(false);

  const change = React.useCallback((next: boolean, details?: OpenChangeDetails) => {
    const current = latest.current;
    if (!next && (details?.reason === 'trigger-press' || details?.reason === 'escape-key')) {
      blocked.current = true;
    }
    if (next && (current.off || (blocked.current && details?.reason === 'trigger-focus'))) {
      details?.cancel?.();
      return;
    }
    if (next === current.wanted) return;
    current.wanted = next;
    if (next) setAwake(true);
    setOpenState(next);
    current.onOpenChange?.(next);
  }, []);

  // Hidden content closes an uncontrolled tooltip. A controlled caller can keep requesting open
  // while hidden, in which case the tooltip returns when the content becomes visible.
  React.useEffect(() => {
    if (off) change(false);
  }, [off, change]);

  const focusTrigger = React.useCallback(
    (trigger: HTMLElement) => {
      listenForWindowBlur();
      focusBlocks.set(trigger, () => {
        if (!latest.current.wanted) blocked.current = true;
      });
      if (blocked.current) return;
      if (trigger.matches(':focus-visible')) change(true);
    },
    [change],
  );
  const releaseBlock = React.useCallback(() => {
    blocked.current = false;
  }, []);

  const presence = React.useMemo(
    () => ({ awake, present, open: isOpen, setHidden, change, focusTrigger, releaseBlock }),
    [awake, present, isOpen, change, focusTrigger, releaseBlock],
  );
  return (
    <TooltipPart
      open={awake ? isOpen : undefined}
      delay={delay ?? providerDelay}
      closeDelay={closeDelay}
      disabled={off}
      onOpenChange={(next, details) => change(next, details)}
      onOpenChangeComplete={(next) => {
        if (!next) setPresent(false);
        onOpenChangeComplete?.(next);
      }}
    >
      <Presence.Provider value={presence}>{children}</Presence.Provider>
    </TooltipPart>
  );
}

type TooltipTriggerProps = React.ComponentProps<'button'> & {
  /**
   * An element to render in place of the button, with the trigger's props merged in, or a function
   * of those props that returns the element.
   */
  render?: RenderProp;
};

// UI SDK names or describes the trigger by its content; Base UI did neither, and the callers name
// and describe their triggers themselves (the icon button by its label, the planning blocks by
// their own descriptions), so the trigger drops the ids UI SDK points at its content and keeps the
// ARIA its caller gives. The caller's data-slot wins over UI SDK's, so the sidebar's menu button
// keeps sidebar-menu-button behind its tooltip. A caller's element sets its own type: a div or a
// link gets none. UI SDK opens the tooltip when focus follows a key; Base UI opened it whenever
// the focused trigger matched :focus-visible, a focus() from a script included, and so does this
// trigger. Escape on the trigger closes an open tooltip and goes no further, as with Base UI, so
// the Escape stacks of the board and the Gantt see it only once the tooltip is closed.
function TooltipTrigger({
  render,
  onFocus,
  onBlur,
  onKeyDown,
  onPointerLeave,
  onPointerMoveCapture,
  ...props
}: TooltipTriggerProps) {
  const tooltip = React.useContext(Presence);
  const describedBy = props['aria-describedby'];
  const labelledBy = props['aria-labelledby'];
  const slot = (props as Record<string, unknown>)['data-slot'] ?? 'tooltip-trigger';
  return (
    <TooltipTriggerPart
      data-slot="tooltip-trigger"
      {...props}
      onFocus={(event: React.FocusEvent<HTMLButtonElement>) => {
        onFocus?.(event);
        tooltip.focusTrigger(event.currentTarget);
      }}
      onBlur={(event: React.FocusEvent<HTMLButtonElement>) => {
        // A window blur leaves the trigger active until the window regains focus.
        if (document.activeElement !== event.currentTarget) focusBlocks.delete(event.currentTarget);
        onBlur?.(event);
        tooltip.releaseBlock();
      }}
      onPointerLeave={(event: React.PointerEvent<HTMLButtonElement>) => {
        onPointerLeave?.(event);
        tooltip.releaseBlock();
      }}
      onPointerMoveCapture={(event: React.PointerEvent<HTMLButtonElement>) => {
        onPointerMoveCapture?.(event);
        // A board block captures the pointer during a drag, so it gets no pointerleave.
        if (event.buttons && tooltip.open) tooltip.change(false, { reason: 'trigger-press' });
      }}
      onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
        onKeyDown?.(event);
        if (event.key === 'Escape' && tooltip.open && !event.defaultPrevented) {
          event.stopPropagation();
          tooltip.change(false, { reason: 'escape-key' });
        }
      }}
      render={(partProps: Record<string, unknown>) => {
        const {
          'aria-describedby': _describedBy,
          'aria-labelledby': _labelledBy,
          type,
          ...own
        } = partProps;
        if (describedBy !== undefined) own['aria-describedby'] = describedBy;
        if (labelledBy !== undefined) own['aria-labelledby'] = labelledBy;
        own['data-slot'] = slot;
        return (
          <TriggerElement props={render === undefined ? { ...own, type } : own} render={render} />
        );
      }}
    />
  );
}

// The trigger's element with Base UI's render meaning: the caller's element wins its own props,
// and UI SDK's ref and the element's ref both get the node.
function TriggerElement({
  props,
  render,
}: {
  props: Record<string, unknown>;
  render?: RenderProp;
}) {
  const { open } = React.useContext(Presence);
  return useRender({ defaultTagName: 'button', props, render, state: { open } });
}

type TooltipContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
};

// An awake tooltip keeps its content in the body while closed, hidden; its children render only
// while the tooltip is open or closing, as Base UI mounted them. A caller's hidden (the sidebar's,
// while it is expanded) keeps the tooltip from opening and closes an open one, as Base UI's hidden
// popup never showed; UI SDK manages the content's own hidden attribute.
function TooltipContent({
  className,
  side = 'top',
  sideOffset = 4,
  align = 'center',
  alignOffset = 0,
  hidden,
  children,
  ...props
}: TooltipContentProps) {
  const { awake, present, setHidden } = React.useContext(Presence);
  React.useLayoutEffect(() => {
    setHidden(hidden === true);
    return () => setHidden(false);
  }, [hidden, setHidden]);
  if (!awake) return null;
  return (
    <TooltipContentPart
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      // In the body, as Base UI's portal put it. React passes a portal's events up the component
      // tree either way; in place, a card inside a grid row would be a DOM child of the row, so the
      // row's native listeners, its CSS and its :focus-within would reach the card.
      container={document.body}
      // NorthMES edit: the D1 Tooltip colors, --primary and --primary-foreground. overflow-visible
      // keeps the arrow, which sits outside the card, unclipped: the browser's own styles give a
      // popover overflow: auto. UI SDK's reset may already undo that; the class stays until a
      // browser shows it is not needed.
      data-slot="tooltip-content"
      className={cn(
        'z-50 inline-flex overflow-visible w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-50 **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
    >
      {present && (
        <>
          {children}
          <TooltipArrowPart className="z-50 size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-primary fill-primary data-[side=bottom]:top-1 data-[side=inline-end]:top-1/2! data-[side=inline-end]:-left-1 data-[side=inline-end]:-translate-y-1/2 data-[side=inline-start]:top-1/2! data-[side=inline-start]:-right-1 data-[side=inline-start]:-translate-y-1/2 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
        </>
      )}
    </TooltipContentPart>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
