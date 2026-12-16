import { Button as ButtonPart } from '@ui-sdk/react/button';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import { LoaderCircle } from 'lucide-react';
import * as React from 'react';

// NorthMES edit: the D1 variants and sizes (docs/design/ui/ui-189-tokens.md, Components), the D1
// two-tone focus ring from app.css instead of shadcn's ring, and the loading state (D1 Q8).
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-colors motion-reduce:transition-none select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-busy:cursor-progress aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover',
        outline:
          'border-input bg-card text-foreground hover:border-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80 aria-expanded:bg-secondary/80',
        ghost:
          'text-foreground hover:bg-accent hover:text-accent-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground',
        destructive: 'border-destructive bg-card text-destructive hover:bg-destructive-subtle',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default:
          'h-(--nm-control-height) gap-2 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3',
        /** IconButton: 36 px square. */
        icon: 'size-(--nm-control-height)',
        /** The 24 px target of Clear search and a chip's remove button. */
        'icon-sm': 'size-(--nm-target-min) rounded-md',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

/**
 * Hands an error to the window's error event, as an uncaught error. Every browser NorthMES supports
 * has reportError; a runtime without it, such as the test DOM, gets the error event itself.
 */
function reportUncaught(error: unknown) {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error);
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  window.dispatchEvent(new ErrorEvent('error', { error, message }));
}

type ButtonProps = Omit<React.ComponentProps<'button'>, 'onClick'> &
  VariantProps<typeof buttonVariants> & {
    'data-slot'?: string;
    /** Runs on a click, Enter or Space; the element is the button, or the link it renders as. */
    onClick?: React.MouseEventHandler<HTMLElement>;
    /**
     * The action is running: the button keeps focus and its name, reports aria-busy and
     * aria-disabled, shows a spinner and ignores activation until the action ends (D1 Q8).
     */
    loading?: boolean;
    /** An element to render in place of the button, such as a link, with the button's props merged in. */
    render?: React.ReactElement;
  };

function Button({
  className,
  variant = 'default',
  size = 'default',
  loading = false,
  disabled = false,
  'data-slot': slot,
  render,
  onClick,
  children,
  ...props
}: ButtonProps) {
  return (
    <ButtonPart
      // UI SDK gives the render element's slot precedence over its own.
      render={
        slot && React.isValidElement<{ 'data-slot'?: string }>(render)
          ? React.cloneElement(render, { 'data-slot': slot })
          : (render ?? <button type={props.type ?? 'button'} data-slot={slot ?? 'button'} />)
      }
      data-variant={variant}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      // UI SDK keeps a button pending while the promise its click handler returns runs; the
      // NorthMES button shows a running action only through loading, so the promise stays out.
      // UI SDK also catches what the handler throws and keeps it in the part's state, so the
      // button reports it to the window as an uncaught error, as it was before UI SDK.
      onClick={
        onClick &&
        ((event: React.MouseEvent<HTMLElement>) => {
          try {
            onClick(event);
          } catch (error) {
            reportUncaught(error);
          }
        })
      }
      disabled={disabled || loading}
      focusableWhenDisabled={loading}
      aria-busy={loading || undefined}
    >
      {loading && <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />}
      {children}
    </ButtonPart>
  );
}

export { Button, buttonVariants };
