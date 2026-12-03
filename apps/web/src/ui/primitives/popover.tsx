import {
  PopoverContent as PopoverContentPart,
  PopoverDescription as PopoverDescriptionPart,
  Popover as PopoverPart,
  PopoverTitle as PopoverTitlePart,
  PopoverTrigger as PopoverTriggerPart,
} from '@ui-sdk/react/popover';
import { cn } from 'cn';
import type * as React from 'react';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';

type PopoverProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  /** True traps focus, locks scroll and makes the page outside inert, as Base UI's modal did. */
  modal?: boolean;
  children?: React.ReactNode;
};

function Popover({ onOpenChange, modal = false, ...props }: PopoverProps) {
  return (
    <PopoverPart
      modal={modal}
      onOpenChange={onOpenChange && ((open) => onOpenChange(open))}
      {...props}
    />
  );
}

type PopoverTriggerProps = React.ComponentProps<'button'> & {
  /**
   * An element to render in place of the button, with the trigger's props merged in, or a function
   * of those props that returns the element.
   */
  render?: RenderProp;
  /** Base UI's hint that the render element is no native button; UI SDK needs none. */
  nativeButton?: boolean;
};

// A caller's element sets its own type: a div gets none.
function PopoverTrigger({ render, nativeButton: _nativeButton, ...props }: PopoverTriggerProps) {
  return (
    <PopoverTriggerPart
      data-slot="popover-trigger"
      {...props}
      render={(partProps: Record<string, unknown>) => {
        const { type: _type, ...own } = partProps;
        return <TriggerElement props={render === undefined ? partProps : own} render={render} />;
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

type PopoverContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
};

// In the body, as Base UI's portal put it: in place, a popover inside a grid row would be a child of
// the row, and its presses would reach the row's handlers in the page too. Escape that closes it
// goes no further, as with Base UI: React passes a portal's keys on to the components around it, and
// the board's Escape stack would clear the selection with the same key.
function PopoverContent({
  className,
  onKeyDown,
  align = 'center',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  ...props
}: PopoverContentProps) {
  return (
    <PopoverContentPart
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      container={document.body}
      data-slot="popover-content"
      // overflow-visible undoes the browser's overflow: auto on a popover, which Base UI's had not.
      className={cn(
        'z-50 flex w-72 overflow-visible origin-(--transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (event.key === 'Escape') event.stopPropagation();
      }}
    />
  );
}

function PopoverHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="popover-header"
      className={cn('flex flex-col gap-0.5 text-sm', className)}
      {...props}
    />
  );
}

function PopoverTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <PopoverTitlePart
      data-slot="popover-title"
      className={cn('font-medium', className)}
      {...props}
    />
  );
}

function PopoverDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <PopoverDescriptionPart
      data-slot="popover-description"
      className={cn('text-muted-foreground', className)}
      {...props}
    />
  );
}

export { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger };
