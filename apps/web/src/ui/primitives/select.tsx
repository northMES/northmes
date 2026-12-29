import {
  SelectContent as SelectContentPart,
  SelectGroupLabel as SelectGroupLabelPart,
  SelectGroup as SelectGroupPart,
  SelectItemIndicator as SelectItemIndicatorPart,
  SelectItem as SelectItemPart,
  Select as SelectPart,
  SelectSeparator as SelectSeparatorPart,
  SelectTrigger as SelectTriggerPart,
  SelectValue as SelectValuePart,
} from '@ui-sdk/react/select';
import { cn } from 'cn';
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react';
import * as React from 'react';
import { consumeOutsidePress } from '#ui/lib/dialog.ts';
import { slotted } from '#ui/lib/part-element.tsx';
import { usePopupContainer } from '#ui/lib/popup-container.ts';

/** Base UI's items: the labels of the values, as a list or by value. */
type SelectItems<Value extends string> =
  | readonly { value: Value; label: string }[]
  | Readonly<Record<string, string>>;

type SelectProps<Value extends string> = {
  value?: Value | null;
  defaultValue?: Value | null;
  onValueChange?: (value: Value | null) => void;
  /** The labels of the values, which the value shows when it has no children. */
  items?: SelectItems<Value>;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  children?: React.ReactNode;
};

function labelOf<Value extends string>(items: SelectItems<Value> | undefined, value: Value) {
  if (items === undefined) return undefined;
  return Array.isArray(items)
    ? (items as readonly { value: Value; label: string }[]).find((item) => item.value === value)
        ?.label
    : Object.hasOwn(items, value)
      ? (items as Readonly<Record<string, string>>)[value]
      : undefined;
}

// The items stay a lookup of labels: UI SDK's own items would render the list for it. The press
// outside that closes the list reaches nothing, as with Base UI's modal select: UI SDK prevents the
// pointerdown and swallows the pointer's click after it, and leaves a keyboard's click (detail 0)
// alone. A dialog or sheet under the list stays open on that press, a tap included
// (consumeOutsidePress). Base UI also locked the page's scroll while the list was open; UI SDK's
// modal true would lock it but also make the page inert, so the select stays modal for the pointer
// only.
function Select<Value extends string = string>({
  onValueChange,
  onOpenChange,
  items,
  ...props
}: SelectProps<Value>) {
  return (
    <SelectPart<Value>
      {...props}
      itemToLabel={items === undefined ? undefined : (value) => labelOf(items, value) ?? value}
      onValueChange={onValueChange && ((value) => onValueChange(value))}
      onOpenChange={(open, details) => {
        consumeOutsidePress(details);
        onOpenChange?.(open);
      }}
    />
  );
}

function SelectGroup({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <SelectGroupPart
      className={cn('scroll-my-1 p-1', className)}
      {...props}
      render={slotted('select-group', 'div')}
    />
  );
}

function SelectValue({
  className,
  ...props
}: Omit<React.ComponentProps<'span'>, 'placeholder'> & { placeholder?: string }) {
  return (
    <SelectValuePart
      className={cn('flex flex-1 text-left', className)}
      {...props}
      render={slotted('select-value', 'span')}
    />
  );
}

// NorthMES edit: the default size takes the D1 control height, as Input does (ui-189, Components).
function SelectTrigger({
  className,
  size = 'default',
  children,
  ...props
}: React.ComponentProps<'button'> & {
  size?: 'sm' | 'default';
}) {
  return (
    <SelectTriggerPart
      data-size={size}
      className={cn(
        "flex w-fit items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-(--nm-control-height) data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
      render={slotted('select-trigger', 'button')}
    >
      {children}
      <ChevronDownIcon aria-hidden className="pointer-events-none size-4 text-muted-foreground" />
    </SelectTriggerPart>
  );
}

type SelectContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  /** Whether the list overlaps the trigger so the chosen item sits on it. Default true. */
  alignItemWithTrigger?: boolean;
};

// In the body, as Base UI's portal put it, or in the dialog or sheet around it, so Tab stays
// there (usePopupContainer). Escape that closes the list goes no further, as with Base
// UI: UI SDK lets an ancestor hear the handled key, and React passes a portal's keys on to the
// components around it.
function SelectContent({
  className,
  children,
  side = 'bottom',
  sideOffset = 4,
  align = 'center',
  alignOffset = 0,
  alignItemWithTrigger = true,
  onKeyDown,
  ...props
}: SelectContentProps) {
  const container = usePopupContainer();
  return (
    <SelectContentPart
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      alignItemWithTrigger={alignItemWithTrigger}
      container={container}
      data-align-trigger={alignItemWithTrigger}
      className={cn(
        'scroll-py-6',
        'relative isolate z-50 max-h-(--available-height) w-(--anchor-width) min-w-36 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (event.key === 'Escape') event.stopPropagation();
      }}
      render={slotted('select-content', 'div')}
    >
      <SelectScrollUpButton />
      {children}
      <SelectScrollDownButton />
    </SelectContentPart>
  );
}

function SelectLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <SelectGroupLabelPart
      className={cn('px-1.5 py-1 text-xs text-muted-foreground', className)}
      {...props}
      render={slotted('select-label', 'div')}
    />
  );
}

type SelectItemProps = Omit<React.ComponentProps<'div'>, 'onSelect'> & {
  value: string;
  disabled?: boolean;
  /** The text the trigger shows and typing finds, when the content isn't plain text. */
  label?: string;
};

// NorthMES edit: keyboard focus adds a 2 px inset --focus-outline to --accent, as on the menu items
// (D2 build notes, Tokens: menu items; WCAG 1.4.11).
function SelectItem({ className, children, ...props }: SelectItemProps) {
  return (
    <SelectItemPart
      className={cn(
        "relative flex w-full cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus-outline focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className,
      )}
      {...props}
      render={slotted('select-item', 'div')}
    >
      <span className="flex flex-1 shrink-0 gap-2 whitespace-nowrap">{children}</span>
      <SelectItemIndicatorPart className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
        <CheckIcon className="pointer-events-none" />
      </SelectItemIndicatorPart>
    </SelectItemPart>
  );
}

function SelectSeparator({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <SelectSeparatorPart
      className={cn('pointer-events-none -mx-1 my-1 h-px bg-border', className)}
      {...props}
      render={slotted('select-separator', 'div')}
    />
  );
}

// Zero-height sticky anchors keep the arrows out of the list's overflow measurement.
function ScrollArrow({ up, className, ...props }: React.ComponentProps<'div'> & { up: boolean }) {
  const anchor = React.useRef<HTMLDivElement>(null);
  const [visible, setVisible] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  React.useLayoutEffect(() => {
    const list = anchor.current?.parentElement;
    if (!list) return;
    const measure = () => {
      const remaining = up
        ? list.scrollTop
        : list.scrollHeight - list.clientHeight - list.scrollTop;
      setVisible(remaining > 0.5);
      if (remaining <= 0.5) setHovered(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    const options = new MutationObserver(measure);
    options.observe(list, { childList: true, subtree: true, characterData: true });
    list.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      options.disconnect();
      list.removeEventListener('scroll', measure);
    };
  }, [up]);
  React.useEffect(() => {
    const list = anchor.current?.parentElement;
    if (!list || !hovered || !visible) return;
    const timer = window.setInterval(() => {
      list.scrollTop += up ? -8 : 8;
    }, 30);
    return () => window.clearInterval(timer);
  }, [hovered, visible, up]);
  const Icon = up ? ChevronUpIcon : ChevronDownIcon;
  return (
    <div
      ref={anchor}
      aria-hidden="true"
      className={cn('sticky z-10 h-0', up ? 'top-0' : 'bottom-0')}
    >
      {visible && (
        <div
          data-slot={up ? 'select-scroll-up-button' : 'select-scroll-down-button'}
          className={cn(
            'absolute flex w-full cursor-default justify-center bg-popover py-1',
            up ? 'top-0' : 'bottom-0',
            className,
          )}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
          {...props}
        >
          <Icon className="size-4" />
        </div>
      )}
    </div>
  );
}

function SelectScrollUpButton(props: React.ComponentProps<'div'>) {
  return <ScrollArrow {...props} up />;
}

function SelectScrollDownButton(props: React.ComponentProps<'div'>) {
  return <ScrollArrow {...props} up={false} />;
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
