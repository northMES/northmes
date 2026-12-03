import {
  ComboboxChip as ComboboxChipPart,
  ComboboxChipRemove as ComboboxChipRemovePart,
  ComboboxChips as ComboboxChipsPart,
  ComboboxClear as ComboboxClearPart,
  ComboboxContent as ComboboxContentPart,
  ComboboxEmpty as ComboboxEmptyPart,
  ComboboxGroupLabel as ComboboxGroupLabelPart,
  ComboboxGroup as ComboboxGroupPart,
  ComboboxInput as ComboboxInputPart,
  ComboboxItemIndicator as ComboboxItemIndicatorPart,
  ComboboxItem as ComboboxItemPart,
  ComboboxList as ComboboxListPart,
  Combobox as ComboboxPart,
  ComboboxSeparator as ComboboxSeparatorPart,
  ComboboxTrigger as ComboboxTriggerPart,
  ComboboxValue as ComboboxValuePart,
} from '@ui-sdk/react/combobox';
import { cn } from 'cn';
import { CheckIcon, ChevronDownIcon, XIcon } from 'lucide-react';
import * as React from 'react';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';
import { Button } from '#ui/primitives/button.tsx';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '#ui/primitives/input-group.tsx';

// What the parts inside a combobox share: Base UI's items as data, which the list's and a
// collection's render functions map over, the labels of the values, and the values whose items are
// disabled.
type ComboboxData = {
  items: readonly unknown[];
  labelOf?: (value: string) => string;
  disabled: React.RefObject<Set<string>>;
  open: boolean;
  close: () => void;
};

const Data = React.createContext<ComboboxData>({
  items: [],
  disabled: { current: new Set() },
  open: false,
  close: () => {},
});

// The items of the group a collection is in.
const GroupItems = React.createContext<readonly unknown[] | undefined>(undefined);

type ComboboxProps<Value extends string> = {
  /** The items as data: values, or groups that carry their own items, which the list maps over. */
  items?: readonly unknown[];
  value?: Value | null;
  defaultValue?: Value | null;
  onValueChange?: (value: Value | null) => void;
  /** The text a value shows in the input, and the text typing matches. */
  itemToStringLabel?: (value: Value) => string;
  /** Runs when the highlight moves, with the highlighted value, or undefined for none. */
  onItemHighlighted?: (value: Value | undefined) => void;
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

// A disabled item stays in reach of the arrow keys, as with Base UI, so what keeps it can show
// beside the list: UI SDK skips a disabled item, so the item stays enabled for UI SDK and the
// combobox refuses its value instead.
function Combobox<Value extends string = string>({
  items = [],
  onValueChange,
  itemToStringLabel,
  onItemHighlighted,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  children,
  ...props
}: ComboboxProps<Value>) {
  const disabled = React.useRef(new Set<string>());
  const [openState, setOpenState] = React.useState(defaultOpen);
  const open = openProp ?? openState;
  const change = React.useEffectEvent((next: boolean) => {
    setOpenState(next);
    onOpenChange?.(next);
  });
  const data = React.useMemo<ComboboxData>(
    () => ({
      items,
      labelOf: itemToStringLabel as ((value: string) => string) | undefined,
      disabled,
      open,
      close: () => change(false),
    }),
    [items, itemToStringLabel, open],
  );
  return (
    <ComboboxPart<Value>
      {...props}
      open={open}
      itemToLabel={itemToStringLabel}
      onValueChange={(value, details) => {
        if (value !== null && disabled.current.has(value)) {
          details.cancel();
          return;
        }
        onValueChange?.(value);
      }}
      onHighlight={onItemHighlighted && ((value) => onItemHighlighted(value ?? undefined))}
      onOpenChange={(next) => change(next)}
    >
      <Data.Provider value={data}>{children}</Data.Provider>
    </ComboboxPart>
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

// UI SDK sets its own data-slot on each part; the element keeps the NorthMES one.
function slotted(
  slot: string,
  tag: keyof React.JSX.IntrinsicElements,
  extra?: Record<string, unknown>,
  render?: RenderProp,
) {
  return (partProps: Record<string, unknown>) => (
    <PartElement tag={tag} props={{ ...partProps, ...extra, 'data-slot': slot }} render={render} />
  );
}

function ComboboxValue({ children }: { children?: React.ReactNode }) {
  return <ComboboxValuePart>{children}</ComboboxValuePart>;
}

// Out of the tab order while the input sits beside it, as Base UI's was. A slot the element it
// renders as gives, such as the button's, stays.
function ComboboxTrigger({
  className,
  children,
  tabIndex = -1,
  ...props
}: React.ComponentProps<'button'>) {
  const slot = (props as Record<string, unknown>)['data-slot'];
  return (
    <ComboboxTriggerPart
      className={cn("[&_svg:not([class*='size-'])]:size-4", className)}
      tabIndex={tabIndex}
      {...props}
      render={slotted(typeof slot === 'string' ? slot : 'combobox-trigger', 'button')}
    >
      {children}
      <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
    </ComboboxTriggerPart>
  );
}

function ComboboxClear({ className, ...props }: React.ComponentProps<'button'>) {
  return (
    <ComboboxClearPart
      className={cn(className)}
      {...props}
      render={slotted(
        'combobox-clear',
        'button',
        undefined,
        <InputGroupButton variant="ghost" size="icon-xs" />,
      )}
    >
      <XIcon className="pointer-events-none" />
    </ComboboxClearPart>
  );
}

// Escape that closes the list goes no further than the combobox, as with Base UI: UI SDK hears the
// key on the document, after a screen's own Escape stack would have acted on it, so the input closes
// the list itself and keeps the key.
function useStopEscapeWhileOpen(onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>) {
  const { open, close } = React.useContext(Data);
  return (event: React.KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.key !== 'Escape' || !open || event.defaultPrevented) return;
    event.stopPropagation();
    close();
  };
}

function ComboboxInput({
  className,
  children,
  disabled = false,
  showTrigger = true,
  showClear = false,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'defaultValue'> & {
  showTrigger?: boolean;
  showClear?: boolean;
}) {
  const keyDown = useStopEscapeWhileOpen(onKeyDown);
  return (
    <InputGroup className={cn('w-auto', className)}>
      <ComboboxInputPart
        {...props}
        onKeyDown={keyDown}
        render={(partProps: Record<string, unknown>) => (
          <InputGroupInput
            {...(partProps as React.ComponentProps<'input'>)}
            data-slot="input-group-control"
            disabled={disabled}
          />
        )}
      />
      <InputGroupAddon align="inline-end">
        {showTrigger && (
          <InputGroupButton
            size="icon-xs"
            variant="ghost"
            render={<ComboboxTrigger />}
            data-slot="input-group-button"
            className="group-has-data-[slot=combobox-clear]/input-group:hidden data-pressed:bg-transparent"
            disabled={disabled}
          />
        )}
        {showClear && <ComboboxClear disabled={disabled} />}
      </InputGroupAddon>
      {children}
    </InputGroup>
  );
}

type ComboboxContentProps = React.ComponentProps<'div'> & {
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  alignOffset?: number;
  /** An element to open from, such as the chips, in place of the input. */
  anchor?: Element | React.RefObject<Element | null> | null;
};

// In the body, as Base UI's portal put it. Base UI's popup took data-empty while nothing matched;
// UI SDK's Empty part shows itself, so the list keeps no padding of its own then.
function ComboboxContent({
  className,
  side = 'bottom',
  sideOffset = 6,
  align = 'start',
  alignOffset = 0,
  anchor,
  ...props
}: ComboboxContentProps) {
  const anchorElement =
    anchor !== null && anchor !== undefined && 'current' in anchor ? anchor.current : anchor;
  return (
    <ComboboxContentPart
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      anchor={anchorElement ?? undefined}
      container={document.body}
      data-chips={!!anchor}
      className={cn(
        'group/combobox-content relative max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) min-w-[calc(var(--anchor-width)+--spacing(7))] origin-(--transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[chips=true]:min-w-(--anchor-width) data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 *:data-[slot=input-group]:m-1 *:data-[slot=input-group]:mb-0 *:data-[slot=input-group]:h-8 *:data-[slot=input-group]:border-input/30 *:data-[slot=input-group]:bg-input/30 *:data-[slot=input-group]:shadow-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
      render={slotted('combobox-content', 'div')}
    />
  );
}

type ListProps = Omit<React.ComponentProps<'div'>, 'children'> & {
  /** The items, or a function that renders each of the combobox's items, as Base UI's list took. */
  children?: React.ReactNode | ((item: never, index: number) => React.ReactNode);
};

function ComboboxList({ className, children, ...props }: ListProps) {
  const { items } = React.useContext(Data);
  return (
    <ComboboxListPart
      className={cn(
        'no-scrollbar max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0',
        className,
      )}
      {...props}
      render={slotted('combobox-list', 'div')}
    >
      {typeof children === 'function'
        ? items.map((item, index) =>
            (children as (item: unknown, index: number) => React.ReactNode)(item, index),
          )
        : children}
    </ComboboxListPart>
  );
}

type ItemProps = Omit<React.ComponentProps<'div'>, 'onSelect'> & {
  value: string;
  /** Keeps the item from being chosen; the arrow keys still reach it. */
  disabled?: boolean;
};

function ComboboxItem({ className, children, value, disabled = false, ...props }: ItemProps) {
  const { labelOf, disabled: disabledValues } = React.useContext(Data);
  React.useLayoutEffect(() => {
    if (!disabled) return;
    disabledValues.current.add(value);
    return () => {
      disabledValues.current.delete(value);
    };
  }, [disabled, value, disabledValues]);
  return (
    <ComboboxItemPart
      value={value}
      label={labelOf?.(value)}
      className={cn(
        "relative flex w-full cursor-default items-center gap-2 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground not-data-[variant=destructive]:data-highlighted:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
      render={slotted(
        'combobox-item',
        'div',
        disabled ? { 'aria-disabled': true, 'data-disabled': '' } : undefined,
      )}
    >
      {children}
      <ComboboxItemIndicatorPart className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
        <CheckIcon className="pointer-events-none" />
      </ComboboxItemIndicatorPart>
    </ComboboxItemPart>
  );
}

function ComboboxGroup({
  className,
  items,
  ...props
}: React.ComponentProps<'div'> & {
  /** The group's items, which a collection inside it maps over. */
  items?: readonly unknown[];
}) {
  return (
    <GroupItems.Provider value={items}>
      <ComboboxGroupPart
        className={cn(className)}
        {...props}
        render={slotted('combobox-group', 'div')}
      />
    </GroupItems.Provider>
  );
}

// A group's label: UI SDK's group label, which names its group.
function ComboboxLabel({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <ComboboxGroupLabelPart
      className={cn('px-2 py-1.5 text-xs text-muted-foreground', className)}
      {...props}
      render={slotted('combobox-label', 'div')}
    />
  );
}

/** Renders each item of the group it is in, or of the combobox outside a group. */
function ComboboxCollection({
  children,
}: {
  children: (item: never, index: number) => React.ReactNode;
}) {
  const { items } = React.useContext(Data);
  const groupItems = React.useContext(GroupItems);
  const render = children as (item: unknown, index: number) => React.ReactNode;
  return <>{(groupItems ?? items).map((item, index) => render(item, index))}</>;
}

function ComboboxEmpty({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <ComboboxEmptyPart
      className={cn(
        'hidden w-full justify-center py-2 text-center text-sm text-muted-foreground data-empty:flex group-data-empty/combobox-content:flex',
        className,
      )}
      {...props}
      render={slotted('combobox-empty', 'div')}
    />
  );
}

function ComboboxSeparator({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <ComboboxSeparatorPart
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
      render={slotted('combobox-separator', 'div')}
    />
  );
}

function ComboboxChips({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <ComboboxChipsPart
      className={cn(
        'flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input bg-transparent bg-clip-padding px-2.5 py-1 text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 has-data-[slot=combobox-chip]:px-1 dark:bg-input/30 dark:has-aria-invalid:border-destructive/50 dark:has-aria-invalid:ring-destructive/40',
        className,
      )}
      {...props}
      render={slotted('combobox-chips', 'div')}
    />
  );
}

// NorthMES edit: the remove button takes D1's 24 px icon size, icon-sm, as Button has no icon-xs.
// UI SDK names a chip by the value it shows.
function ComboboxChip({
  className,
  children,
  value,
  showRemove = true,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onSelect'> & {
  value: string;
  showRemove?: boolean;
}) {
  return (
    <ComboboxChipPart
      value={value}
      className={cn(
        'flex h-[calc(--spacing(5.25))] w-fit items-center justify-center gap-1 rounded-sm bg-muted px-1.5 text-xs font-medium whitespace-nowrap text-foreground has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50 has-data-[slot=combobox-chip-remove]:pr-0',
        className,
      )}
      {...props}
      render={slotted('combobox-chip', 'div')}
    >
      {children}
      {showRemove && (
        <ComboboxChipRemovePart
          className="-ml-1 opacity-50 hover:opacity-100"
          render={slotted(
            'combobox-chip-remove',
            'button',
            undefined,
            <Button variant="ghost" size="icon-sm" />,
          )}
        >
          <XIcon className="pointer-events-none" />
        </ComboboxChipRemovePart>
      )}
    </ComboboxChipPart>
  );
}

function ComboboxChipsInput({
  className,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'defaultValue'>) {
  const keyDown = useStopEscapeWhileOpen(onKeyDown);
  return (
    <ComboboxInputPart
      className={cn('min-w-16 flex-1 outline-none', className)}
      {...props}
      onKeyDown={keyDown}
      render={slotted('combobox-chip-input', 'input')}
    />
  );
}

function useComboboxAnchor() {
  return React.useRef<HTMLDivElement | null>(null);
}

export {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
};
