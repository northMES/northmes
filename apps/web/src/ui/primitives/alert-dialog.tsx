import {
  AlertDialogBackdrop as AlertDialogBackdropPart,
  AlertDialogClose as AlertDialogClosePart,
  AlertDialogContent as AlertDialogContentPart,
  AlertDialogDescription as AlertDialogDescriptionPart,
  AlertDialog as AlertDialogPart,
  AlertDialogTitle as AlertDialogTitlePart,
  AlertDialogTrigger as AlertDialogTriggerPart,
} from '@ui-sdk/react/alert-dialog';
import { cn } from 'cn';
import type * as React from 'react';
import {
  type FocusTarget,
  finalFocusOf,
  initialFocusOf,
  stopHandledEscape,
} from '#ui/lib/dialog.ts';
import { PopupContainer, useContainerRef } from '#ui/lib/popup-container.ts';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';
import { Button } from '#ui/primitives/button.tsx';

/** Why the dialog opens or closes, such as trigger-press, close-press or escape-key. */
type OpenChangeDetails = { reason: string };

type AlertDialogProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  children?: React.ReactNode;
};

// In the body, as Base UI's portal put the backdrop and the popup. An alert dialog is always modal
// and a press outside never closes it, as with Base UI.
function AlertDialog({ onOpenChange, ...props }: AlertDialogProps) {
  return (
    <AlertDialogPart
      container={document.body}
      onOpenChange={
        onOpenChange && ((open, details) => onOpenChange(open, { reason: details.reason }))
      }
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

function AlertDialogTrigger({ render, nativeButton = true, ...props }: ButtonPartProps) {
  return (
    <AlertDialogTriggerPart
      {...props}
      render={buttonPart('alert-dialog-trigger', render, nativeButton)}
    />
  );
}

// Base UI's alert dialog needed a portal part; UI SDK shows it in the top layer, in the body.
function AlertDialogPortal({ children }: { children?: React.ReactNode }) {
  return children;
}

// h-auto and w-auto undo the browser's fit-content size of a popover, which UI SDK's own reset
// keys on its alert-dialog-backdrop slot, not on this one.
function AlertDialogOverlay({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <AlertDialogBackdropPart
      className={cn(
        'fixed inset-0 isolate z-50 h-auto w-auto bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0',
        className,
      )}
      {...props}
      render={(partProps: Record<string, unknown>) => (
        <PartElement tag="div" props={{ ...partProps, 'data-slot': 'alert-dialog-overlay' }} />
      )}
    />
  );
}

type AlertDialogContentProps = React.ComponentProps<'div'> & {
  size?: 'default' | 'sm';
  /** Where focus goes as the dialog opens. Default: its first Close part, such as Cancel. */
  initialFocus?: FocusTarget;
  /** Where focus goes as the dialog closes. Default: the trigger, or the element focused before. */
  finalFocus?: FocusTarget;
};

// A caller's aria-describedby wins over the description's id, as with Base UI: ConfirmDialog adds
// its details to the description that way. Escape that the alert dialog handled as the top layer
// goes no further, so the sheet it opened from stays open, as with Base UI's stack of dialogs;
// Escape meant for a tooltip above it reaches UI SDK's listener on the document.
function AlertDialogContent({
  className,
  size = 'default',
  initialFocus,
  finalFocus,
  'aria-describedby': describedBy,
  ref,
  children,
  ...props
}: AlertDialogContentProps) {
  // Menus, selects and popovers inside render into the dialog, so its Tab trap hears their keys.
  const [node, contentRef, content] = useContainerRef(ref);
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogContentPart
        data-slot="alert-dialog-content"
        data-size={size}
        ref={contentRef}
        initialFocus={initialFocusOf(initialFocus, content)}
        finalFocus={finalFocusOf(finalFocus, content)}
        className={cn(
          'group/alert-dialog-content fixed top-1/2 left-1/2 z-50 grid w-full -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none data-[size=default]:max-w-xs data-[size=sm]:max-w-xs data-[size=default]:sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
          className,
        )}
        {...props}
        render={(partProps: Record<string, unknown>) => {
          const own: Record<string, unknown> = {
            ...partProps,
            onKeyDown: stopHandledEscape(partProps),
          };
          if (describedBy !== undefined) own['aria-describedby'] = describedBy;
          return <PartElement tag="div" props={own} />;
        }}
      >
        <PopupContainer.Provider value={node}>{children}</PopupContainer.Provider>
      </AlertDialogContentPart>
    </AlertDialogPortal>
  );
}

function AlertDialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(
        'grid grid-rows-[auto_1fr] place-items-center gap-1.5 text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:place-items-start sm:group-data-[size=default]/alert-dialog-content:text-left sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]',
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        '-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogMedia({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn(
        "mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:group-data-[size=default]/alert-dialog-content:row-span-2 *:[svg:not([class*='size-'])]:size-6",
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <AlertDialogTitlePart
      data-slot="alert-dialog-title"
      className={cn(
        'text-base font-medium sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2',
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <AlertDialogDescriptionPart
      data-slot="alert-dialog-description"
      className={cn(
        'text-sm text-balance text-muted-foreground md:text-pretty *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

function AlertDialogAction({ className, ...props }: React.ComponentProps<typeof Button>) {
  return <Button data-slot="alert-dialog-action" className={cn(className)} {...props} />;
}

function AlertDialogCancel({
  className,
  variant = 'outline',
  size = 'default',
  ...props
}: Omit<ButtonPartProps, 'render' | 'nativeButton'> &
  Pick<React.ComponentProps<typeof Button>, 'variant' | 'size'>) {
  return (
    <AlertDialogClosePart
      className={cn(className)}
      {...props}
      render={buttonPart('alert-dialog-cancel', <Button variant={variant} size={size} />, true)}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
};
