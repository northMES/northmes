import {
  DialogBackdrop as DialogBackdropPart,
  DialogClose as DialogClosePart,
  DialogContent as DialogContentPart,
  DialogDescription as DialogDescriptionPart,
  Dialog as DialogPart,
  DialogTitle as DialogTitlePart,
  DialogTrigger as DialogTriggerPart,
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

/** Why the dialog opens or closes, such as trigger-press, close-press, escape-key or outside-press. */
type OpenChangeDetails = { reason: string };

type DialogProps = {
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

// In the body, as Base UI's portal put the backdrop and the popup: in place, a dialog opened from a
// grid row or a toolbar would be their child in the page, under their styles and selectors. UI SDK
// shows both in the top layer either way. A press or a tap on the backdrop that a menu, a select or
// a combobox in the dialog consumed closes only that popup, as with Base UI.
function Dialog({ onOpenChange, ...props }: DialogProps) {
  return (
    <DialogPart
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

function DialogTrigger({ render, nativeButton = true, ...props }: ButtonPartProps) {
  return (
    <DialogTriggerPart {...props} render={buttonPart('dialog-trigger', render, nativeButton)} />
  );
}

// Base UI's dialog needed a portal part; UI SDK shows the dialog in the top layer, in the body.
function DialogPortal({ children }: { children?: React.ReactNode }) {
  return children;
}

function DialogClose({ render, nativeButton = true, ...props }: ButtonPartProps) {
  return <DialogClosePart {...props} render={buttonPart('dialog-close', render, nativeButton)} />;
}

// w-auto and h-auto undo the browser's fit-content size of a popover, which UI SDK's own reset
// keys on its dialog-backdrop slot, not on this one.
function DialogOverlay({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <DialogBackdropPart
      className={cn(
        'fixed inset-0 isolate z-50 h-auto w-auto bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
        className,
      )}
      {...props}
      render={(partProps: Record<string, unknown>) => (
        <PartElement tag="div" props={{ ...partProps, 'data-slot': 'dialog-overlay' }} />
      )}
    />
  );
}

type DialogContentProps = React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
  /** Where focus goes as the dialog opens. Default: its first control. */
  initialFocus?: FocusTarget;
  /** Where focus goes as the dialog closes. Default: the trigger, or the element focused before. */
  finalFocus?: FocusTarget;
};

// Escape that the dialog handled as the top layer goes no further, as with Base UI, so a screen's
// Escape stack around it waits; Escape meant for a layer above it, such as a tooltip the pointer
// opened, reaches UI SDK's listener on the document.
function DialogContent({
  className,
  children,
  showCloseButton = true,
  initialFocus,
  finalFocus,
  ref,
  ...props
}: DialogContentProps) {
  // Menus, selects and popovers inside render into the dialog, so its Tab trap hears their keys.
  const [node, contentRef, content] = useContainerRef(ref);
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogContentPart
        data-slot="dialog-content"
        ref={contentRef}
        initialFocus={initialFocusOf(initialFocus, content)}
        finalFocus={finalFocusOf(finalFocus, content)}
        className={cn(
          'fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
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
          <DialogClose
            render={<Button variant="ghost" className="absolute top-2 right-2" size="icon-sm" />}
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogClose>
        )}
      </DialogContentPart>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div data-slot="dialog-header" className={cn('flex flex-col gap-2', className)} {...props} />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  showCloseButton?: boolean;
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        '-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && <DialogClose render={<Button variant="outline" />}>Close</DialogClose>}
    </div>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <DialogTitlePart
      data-slot="dialog-title"
      className={cn('text-base leading-none font-medium', className)}
      {...props}
    />
  );
}

type DialogDescriptionProps = React.ComponentProps<'p'> & {
  /** An element to render in place of the paragraph, such as a div that holds paragraphs. */
  render?: RenderProp;
};

function DialogDescription({ className, render, ...props }: DialogDescriptionProps) {
  return (
    <DialogDescriptionPart
      className={cn(
        'text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
      render={(partProps: Record<string, unknown>) => (
        <PartElement
          tag="p"
          props={{ ...partProps, 'data-slot': 'dialog-description' }}
          render={render}
        />
      )}
    />
  );
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
