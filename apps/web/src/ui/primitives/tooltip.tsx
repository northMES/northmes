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

// Whether the open tooltip's content is on the page (from the start of an open to the end of a
// close, its exit animation included), how the content's hidden reaches the tooltip, and how the
// trigger opens it on focus and closes it on Escape.
const Presence = React.createContext<{
  present: boolean;
  open: boolean;
  setHidden: (hidden: boolean) => void;
  setOpen: (open: boolean) => void;
}>({ present: false, open: false, setHidden: () => {}, setOpen: () => {} });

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
  const [present, setPresent] = React.useState(open ?? defaultOpen);
  const [hidden, setHidden] = React.useState(false);
  const off = disabled === true || hidden;
  const change = React.useEffectEvent((next: boolean) => {
    if (next && off) return;
    setOpenState(next);
    if (next) setPresent(true);
    onOpenChange?.(next);
  });
  const isOpen = open ?? openState;
  const presence = React.useMemo(
    () => ({
      present: present || open === true,
      open: isOpen,
      setHidden,
      setOpen: (next: boolean) => change(next),
    }),
    [present, open, isOpen],
  );
  return (
    <TooltipPart
      open={isOpen}
      delay={delay ?? providerDelay}
      closeDelay={closeDelay}
      disabled={off}
      onOpenChange={(next) => change(next)}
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
// their own descriptions), so the trigger keeps only the ARIA its caller gives. A caller's element
// sets its own type: a div or a link gets none. UI SDK opens the tooltip when focus follows a key;
// Base UI opened it whenever the focused trigger matched :focus-visible, a focus() from a script
// included, and so does this trigger. Escape on the trigger closes an open tooltip and goes no
// further, as with Base UI, so the Escape stacks of the board and the Gantt see it only once the
// tooltip is closed.
function TooltipTrigger({ render, onFocus, onKeyDown, ...props }: TooltipTriggerProps) {
  const tooltip = React.useContext(Presence);
  return (
    <TooltipTriggerPart
      data-slot="tooltip-trigger"
      {...props}
      onFocus={(event: React.FocusEvent<HTMLButtonElement>) => {
        onFocus?.(event);
        if (event.currentTarget.matches(':focus-visible')) tooltip.setOpen(true);
      }}
      onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
        onKeyDown?.(event);
        if (event.key === 'Escape' && tooltip.open && !event.defaultPrevented) {
          event.stopPropagation();
          tooltip.setOpen(false);
        }
      }}
      render={(partProps: Record<string, unknown>) => {
        const {
          'aria-describedby': _describedBy,
          'aria-labelledby': _labelledBy,
          type: _type,
          ...own
        } = partProps;
        return (
          <TriggerElement
            props={render === undefined ? { ...own, type: _type } : own}
            render={render}
          />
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
  return useRender({ defaultTagName: 'button', props, render });
}

type TooltipContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
};

// UI SDK keeps the content on the page while closed, hidden; its children render only while the
// tooltip is open or closing, as Base UI mounted them, so a closed card costs nothing. A caller's
// hidden (the sidebar's, while it is expanded) keeps the tooltip from opening, as Base UI's hidden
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
  const { present, setHidden } = React.useContext(Presence);
  React.useLayoutEffect(() => setHidden(hidden === true), [hidden, setHidden]);
  return (
    <TooltipContentPart
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      // In the body, as Base UI's portal put it: in place, a card inside a grid row would be a child
      // of the row, and its presses would reach the row's handlers in the page too.
      container={document.body}
      // NorthMES edit: the D1 Tooltip colors, --primary and --primary-foreground. overflow-visible
      // undoes the browser's overflow: auto on a popover, which would clip the arrow.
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
