import {
  DialogBackdrop as SheetBackdropPart,
  DialogClose as SheetClosePart,
  DialogContent as SheetContentPart,
  DialogDescription as SheetDescriptionPart,
  Dialog as SheetPart,
  DialogTitle as SheetTitlePart,
  DialogTrigger as SheetTriggerPart,
} from '@ui-sdk/react/dialog';
import { cn } from 'cn';
import { XIcon } from 'lucide-react';
import type * as React from 'react';
import {
  type FocusTarget,
  finalFocusOf,
  initialFocusOf,
  isConsumedOutsidePress,
  stopHandledEscape,
} from '#ui/lib/dialog.ts';
import { PopupContainer, useContainerRef } from '#ui/lib/popup-container.ts';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';
import { Button } from '#ui/primitives/button.tsx';

// The sheet is UI SDK's dialog with the sheet's classes, as it was Base UI's dialog: UI SDK's drawer
// would slide and swipe it itself, over the sheet's own transitions.

/** Why the sheet opens or closes, such as trigger-press, close-press, escape-key or outside-press. */
type OpenChangeDetails = { reason: string };

type SheetProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  /**
   * True (the default) makes the page outside inert, locks its scroll and keeps focus inside;
   * 'trap-focus' only keeps focus inside; false leaves the page usable.
   */
  modal?: boolean | 'trap-focus';
  children?: React.ReactNode;
};

// In the body, as Base UI's portal put the backdrop and the popup. A press on the backdrop that a
// menu or a select in the sheet consumed closes only that popup, as with Base UI.
function Sheet({ onOpenChange, ...props }: SheetProps) {
  return (
    <SheetPart
      container={document.body}
      onOpenChange={(open, details) => {
        if (isConsumedOutsidePress(details)) {
          details.cancel();
          return;
        }
        onOpenChange?.(open, { reason: details.reason });
      }}
      {...props}
    />
  );
}

// A part's element with Base UI's render meaning: the caller's element wins its own props, and UI
// SDK's ref and the element's ref both get the node.
function PartElement({
  tag,
  props,
  render,
}: {
  tag: keyof React.JSX.IntrinsicElements;
  props: Record<string, unknown>;
  render?: RenderProp;
}) {
  return useRender({ defaultTagName: tag, props, render });
}

type ButtonPartProps = Omit<React.ComponentProps<'button'>, 'value'> & {
  /**
   * An element to render in place of the button, with the part's props merged in, or a function of
   * those props that returns the element.
   */
  render?: RenderProp;
  /**
   * Base UI's hint: false when the render element is no native button, which then gets no
   * `type="button"`. Default true.
   */
  nativeButton?: boolean;
};

// A native button gets type="button", as with Base UI, unless the caller's element sets its own. A
// caller's element keeps its own data-slot, as Base UI's render left the button's.
function buttonPart(slot: string, render: RenderProp | undefined, nativeButton: boolean) {
  return (partProps: Record<string, unknown>) => {
    const { type, 'data-slot': _slot, ...own } = partProps;
    const props = render === undefined ? { ...own, 'data-slot': slot } : own;
    return (
      <PartElement tag="button" props={nativeButton ? { ...props, type } : props} render={render} />
    );
  };
}

function SheetTrigger({ render, nativeButton = true, ...props }: ButtonPartProps) {
  return <SheetTriggerPart {...props} render={buttonPart('sheet-trigger', render, nativeButton)} />;
}

function SheetClose({ render, nativeButton = true, ...props }: ButtonPartProps) {
  return <SheetClosePart {...props} render={buttonPart('sheet-close', render, nativeButton)} />;
}

// Base UI's sheet needed a portal part; UI SDK shows the sheet in the top layer, in the body.
function SheetPortal({ children }: { children?: React.ReactNode }) {
  return children;
}

// h-auto and w-auto undo the browser's fit-content size of a popover, which UI SDK's own reset
// keys on its dialog-backdrop slot, not on this one.
function SheetOverlay({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <SheetBackdropPart
      className={cn(
        'fixed inset-0 z-50 h-auto w-auto bg-black/10 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs',
        className,
      )}
      {...props}
      render={(partProps: Record<string, unknown>) => (
        <PartElement tag="div" props={{ ...partProps, 'data-slot': 'sheet-overlay' }} />
      )}
    />
  );
}

type SheetContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  showCloseButton?: boolean;
  /** Where focus goes as the sheet opens. Default: its first control. */
  initialFocus?: FocusTarget;
  /** Where focus goes as the sheet closes. Default: the trigger, or the element focused before. */
  finalFocus?: FocusTarget;
  /** The caller's name for the sheet, set as data-sheet-slot: the slot is UI SDK's dialog-content. */
  'data-slot'?: string;
};

// The content keeps UI SDK's data-slot, dialog-content, in place of Base UI's sheet-content: UI
// SDK's content hears keys (Tab, Escape) only from inside the element with that slot. A caller's
// data-slot, such as the sidebar's on a phone, goes to data-sheet-slot. Escape that the sheet
// handled as the top layer goes no further, as with Base UI, so a screen's Escape stack around it
// waits; Escape meant for a layer above it, such as a tooltip the pointer opened, reaches UI SDK's
// listener on the document.
function SheetContent({
  className,
  children,
  side = 'right',
  showCloseButton = true,
  initialFocus,
  finalFocus,
  'data-slot': slot,
  ref,
  ...props
}: SheetContentProps) {
  // Menus, selects and popovers inside render into the sheet, so its Tab trap hears their keys.
  const [node, contentRef, content] = useContainerRef(ref);
  return (
    <SheetPortal>
      <SheetOverlay />
      <SheetContentPart
        data-side={side}
        data-sheet-slot={slot}
        ref={contentRef}
        initialFocus={initialFocusOf(initialFocus, content)}
        finalFocus={finalFocusOf(finalFocus, content)}
        className={cn(
          'fixed z-50 flex flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out data-ending-style:opacity-0 data-starting-style:opacity-0 data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=bottom]:data-ending-style:translate-y-[2.5rem] data-[side=bottom]:data-starting-style:translate-y-[2.5rem] data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:border-l data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm',
          className,
        )}
        {...props}
        render={(partProps: Record<string, unknown>) => (
          <PartElement
            tag="div"
            props={{ ...partProps, onKeyDown: stopHandledEscape(partProps) }}
          />
        )}
      >
        <PopupContainer.Provider value={node}>{children}</PopupContainer.Provider>
        {showCloseButton && (
          <SheetClose
            render={<Button variant="ghost" className="absolute top-3 right-3" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </SheetClose>
        )}
      </SheetContentPart>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-header"
      className={cn('flex flex-col gap-0.5 p-4', className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn('mt-auto flex flex-col gap-2 p-4', className)}
      {...props}
    />
  );
}

function SheetTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <SheetTitlePart
      render={(partProps: Record<string, unknown>) => (
        <PartElement tag="h2" props={{ ...partProps, 'data-slot': 'sheet-title' }} />
      )}
      className={cn('text-base font-medium text-foreground', className)}
      {...props}
    />
  );
}

function SheetDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <SheetDescriptionPart
      render={(partProps: Record<string, unknown>) => (
        <PartElement tag="p" props={{ ...partProps, 'data-slot': 'sheet-description' }} />
      )}
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
};
