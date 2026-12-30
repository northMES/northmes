import {
  PopoverContent as PopoverContentPart,
  PopoverDescription as PopoverDescriptionPart,
  Popover as PopoverPart,
  PopoverTitle as PopoverTitlePart,
  PopoverTrigger as PopoverTriggerPart,
} from '@ui-sdk/react/popover';
import { cn } from 'cn';
import type * as React from 'react';
import { consumeOutsidePress } from '#ui/lib/dialog.ts';
import { PartElement } from '#ui/lib/part-element.tsx';
import { usePopupContainer } from '#ui/lib/popup-container.ts';
import type { RenderProp } from '#ui/lib/use-render.ts';

type PopoverProps = {
  open?: boolean;
  defaultOpen?: boolean;
  openOnHover?: boolean;
  delay?: number;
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
      onOpenChange={(open, details) => {
        // A modal popover keeps the press outside that closes it from a dialog or sheet under it.
        if (modal) consumeOutsidePress(details);
        onOpenChange?.(open);
      }}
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
  /**
   * False when the render element is no native button: it then gets role="button" and a tab stop
   * unless it sets its own, as Base UI gave it. Default true.
   */
  nativeButton?: boolean;
};

// A caller's element sets its own type: a div gets none. UI SDK opens the popover on Enter and on
// Space at keydown for any trigger element; Base UI opened a non-button trigger on Space at keyup.
function PopoverTrigger({ render, nativeButton = true, ...props }: PopoverTriggerProps) {
  return (
    <PopoverTriggerPart
      data-slot="popover-trigger"
      {...props}
      render={(partProps: Record<string, unknown>, state: { open: boolean }) => {
        const { type: _type, ...own } = partProps;
        const elementProps = nativeButton ? own : { role: 'button', tabIndex: 0, ...own };
        return (
          <PartElement
            tag="button"
            props={render === undefined ? partProps : elementProps}
            render={render}
            state={state}
          />
        );
      }}
    />
  );
}

type PopoverContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
};

// In the body, as Base UI's portal put it, or in the dialog or sheet around it, so Tab stays
// there (usePopupContainer). React passes a portal's events up the component tree
// either way; in place, a popover inside a grid row would be a DOM child of the row, so the row's
// native listeners, its CSS and its :focus-within would reach it. Escape that closes it goes no
// further, as with Base UI: React passes a portal's keys on to the components around it, and the
// board's Escape stack would clear the selection with the same key.
function PopoverContent({
  className,
  onKeyDown,
  align = 'center',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  ...props
}: PopoverContentProps) {
  const container = usePopupContainer();
  return (
    <PopoverContentPart
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      container={container}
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
