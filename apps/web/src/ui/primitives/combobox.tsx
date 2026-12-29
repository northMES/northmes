import {
  ComboboxChip as ChipPart,
  ComboboxChipRemove as ChipRemovePart,
  ComboboxChips as ChipsPart,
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
import { consumeOutsidePress } from '#ui/lib/dialog.ts';
import { PartElement, slotted } from '#ui/lib/part-element.tsx';
import { usePopupContainer } from '#ui/lib/popup-container.ts';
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
  multiple: boolean;
  open: boolean;
  close: () => void;
  /** Whether nothing matches the input, from the Empty part. */
  empty: boolean;
  setEmpty: (empty: boolean) => void;
};

const Data = React.createContext<ComboboxData>({
  items: [],
  disabled: { current: new Set() },
  multiple: false,
  open: false,
  close: () => {},
  empty: false,
  setEmpty: () => {},
});

// The items of the group a collection is in.
const GroupItems = React.createContext<readonly unknown[] | undefined>(undefined);

type ComboboxProps<Value extends string> = {
  /** The items as data: values, or groups that carry their own items, which the list maps over. */
  items?: readonly unknown[];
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
} & (
  | {
      multiple?: false;
      value?: Value | null;
      defaultValue?: Value | null;
      onValueChange?: (value: Value | null) => void;
    }
  | {
      multiple: true;
      value?: Value[];
      defaultValue?: Value[];
      onValueChange?: (value: Value[]) => void;
    }
);

// A disabled item stays in reach of the arrow keys, as with Base UI, so what keeps it can show
// beside the list: UI SDK skips a disabled item, so the item stays enabled for UI SDK and the
// combobox refuses its value instead.
// One empty list for every combobox without items, so the parts' context stays the same.
const noItems: readonly unknown[] = [];

function Combobox<Value extends string = string>({
  items = noItems,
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
  // The caller's latest onOpenChange, so close keeps one identity for the parts' context.
  const onOpenChangeRef = React.useRef(onOpenChange);
  React.useLayoutEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });
  const change = React.useCallback((next: boolean) => {
    setOpenState(next);
    onOpenChangeRef.current?.(next);
  }, []);
  const close = React.useCallback(() => change(false), [change]);
  // A disabled item's choice is refused, and the list stays open, as with Base UI.
  const refused = React.useRef(false);
  const [empty, setEmpty] = React.useState(false);
  const uncontrolledValues = React.useRef(props.multiple ? (props.defaultValue ?? []) : []);
  const labelOf = React.useMemo(
    () => itemToStringLabel && ((value: string) => itemToStringLabel(value as Value)),
    [itemToStringLabel],
  );
  const multiple = props.multiple ?? false;
  const data = React.useMemo<ComboboxData>(
    () => ({ items, labelOf, disabled, multiple, open, close, empty, setEmpty }),
    [items, labelOf, multiple, open, close, empty],
  );
  if (props.multiple) {
    return (
      <ComboboxPart<Value, true>
        {...props}
        open={open}
        itemToLabel={itemToStringLabel}
        onValueChange={(values, details) => {
          const previous = props.value ?? uncontrolledValues.current;
          if (values.some((value) => disabled.current.has(value) && !previous.includes(value))) {
            details.cancel();
            return;
          }
          if (props.value === undefined) uncontrolledValues.current = values;
          props.onValueChange?.([...values]);
        }}
        onHighlight={onItemHighlighted && ((value) => onItemHighlighted(value ?? undefined))}
        onOpenChange={(next, details) => {
          consumeOutsidePress(details);
          change(next);
        }}
      >
        <Data.Provider value={data}>{children}</Data.Provider>
      </ComboboxPart>
    );
  }
  return (
    <ComboboxPart<Value>
      {...props}
      open={open}
      itemToLabel={itemToStringLabel}
      onValueChange={(value, details) => {
        if (value !== null && disabled.current.has(value)) {
          details.cancel();
          refused.current = true;
          queueMicrotask(() => {
            refused.current = false;
          });
          return;
        }
        props.onValueChange?.(value);
      }}
      onHighlight={onItemHighlighted && ((value) => onItemHighlighted(value ?? undefined))}
      onOpenChange={(next, details) => {
        if (!next && refused.current && details.reason === 'item-press') {
          details.cancel();
          return;
        }
        // A press outside that closes the list leaves a dialog or sheet around it open.
        consumeOutsidePress(details);
        change(next);
      }}
    >
      <Data.Provider value={data}>{children}</Data.Provider>
    </ComboboxPart>
  );
}

function ComboboxValue({ children }: { children?: React.ReactNode }) {
  return <ComboboxValuePart>{children}</ComboboxValuePart>;
}

// Only the button inside ComboboxInput opts out of the tab order.
const toggleOptions = 'Toggle options';
function ComboboxTrigger({ className, children, ...props }: React.ComponentProps<'button'>) {
  const slot = (props as Record<string, unknown>)['data-slot'];
  return (
    <ComboboxTriggerPart
      className={cn("[&_svg:not([class*='size-'])]:size-4", className)}
      aria-label={children == null ? toggleOptions : undefined}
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
      aria-label="Clear selection"
      className={cn(className)}
      {...props}
      render={slotted(
        'combobox-clear',
        'button',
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

// In single mode UI SDK resets the query even after cancellation. In multiple mode it waits
// for acceptance, so let onValueChange distinguish additions from removals.
function useEntersDisabled() {
  const { labelOf, disabled, multiple } = React.useContext(Data);
  return (input: HTMLInputElement) => {
    if (multiple) return false;
    const highlighted = input.getAttribute('aria-activedescendant');
    if (highlighted) {
      return document.getElementById(highlighted)?.getAttribute('aria-disabled') === 'true';
    }
    const text = input.value.trim().toLocaleLowerCase();
    if (text === '') return false;
    for (const value of disabled.current) {
      if ((labelOf?.(value) ?? value).trim().toLocaleLowerCase() === text) return true;
    }
    return false;
  };
}

function ComboboxInput({
  className,
  children,
  disabled,
  showTrigger = true,
  showClear = false,
  onKeyDown,
  ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'defaultValue'> & {
  showTrigger?: boolean;
  showClear?: boolean;
}) {
  const keyDown = useStopEscapeWhileOpen(onKeyDown);
  const entersDisabled = useEntersDisabled();
  return (
    <InputGroup className={cn('w-auto', className)}>
      <ComboboxInputPart
        {...props}
        render={(partProps: Record<string, unknown>) => {
          const { onKeyDown: partKeyDown, ...own } = partProps as React.ComponentProps<'input'>;
          return (
            <InputGroupInput
              {...own}
              onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
                keyDown(event);
                if (event.defaultPrevented) return;
                if (event.key === 'Enter' && entersDisabled(event.currentTarget)) {
                  event.preventDefault();
                  return;
                }
                partKeyDown?.(event);
              }}
              data-slot="input-group-control"
              disabled={disabled || own.disabled}
            />
          );
        }}
      />
      <InputGroupAddon align="inline-end">
        {showTrigger && (
          <InputGroupButton
            aria-label={toggleOptions}
            tabIndex={-1}
            size="icon-xs"
            variant="ghost"
            render={<ComboboxTrigger />}
            data-slot="input-group-button"
            className="group-has-data-[slot=combobox-clear]/input-group:hidden data-pressed:bg-transparent"
            {...(disabled && { disabled })}
          />
        )}
        {showClear && <ComboboxClear {...(disabled && { disabled })} />}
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
  /** An element to open from, in place of the input. */
  anchor?: Element | null;
};

// In the body, as Base UI's portal put it, or in the dialog or sheet around it, so Tab stays
// there (usePopupContainer). A list opened from an anchor is at least as wide as the anchor, where
// shadcn keyed that on its chips. Base UI's popup took data-empty while nothing matched; UI SDK's
// Empty part shows itself, so the list keeps no padding of its own then.
function ComboboxContent({
  className,
  side = 'bottom',
  sideOffset = 6,
  align = 'start',
  alignOffset = 0,
  anchor,
  ...props
}: ComboboxContentProps) {
  const container = usePopupContainer();
  return (
    <ComboboxContentPart
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      anchor={anchor ?? undefined}
      container={container}
      data-anchored={anchor ? '' : undefined}
      className={cn(
        'group/combobox-content relative max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) min-w-[calc(var(--anchor-width)+--spacing(7))] origin-(--transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-anchored:min-w-(--anchor-width) data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 *:data-[slot=input-group]:m-1 *:data-[slot=input-group]:mb-0 *:data-[slot=input-group]:h-8 *:data-[slot=input-group]:border-input/30 *:data-[slot=input-group]:bg-input/30 *:data-[slot=input-group]:shadow-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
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

// Base UI's list took data-empty while nothing matched; UI SDK's sets none, so the list takes it
// from the Empty part's state.
function ComboboxList({ className, children, ...props }: ListProps) {
  const { items, empty } = React.useContext(Data);
  return (
    <ComboboxListPart
      className={cn(
        'no-scrollbar max-h-[min(calc(--spacing(72)---spacing(9)),calc(var(--available-height)---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0',
        className,
      )}
      {...props}
      render={(partProps: Record<string, unknown>) => (
        <PartElement
          tag="div"
          props={{
            ...partProps,
            'data-slot': 'combobox-list',
            'data-empty': empty ? '' : undefined,
          }}
        />
      )}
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
    const values = disabledValues.current;
    values.add(value);
    return () => {
      values.delete(value);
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
        undefined,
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

// The Empty part's element, which tells the list whether nothing matches.
function EmptyElement({ props, empty }: { props: Record<string, unknown>; empty: boolean }) {
  const { setEmpty } = React.useContext(Data);
  React.useLayoutEffect(() => {
    setEmpty(empty);
    return () => setEmpty(false);
  }, [empty, setEmpty]);
  return <PartElement tag="div" props={{ ...props, 'data-slot': 'combobox-empty' }} />;
}

function ComboboxEmpty({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <ComboboxEmptyPart
      className={cn(
        'hidden w-full justify-center py-2 text-center text-sm text-muted-foreground data-empty:flex group-data-empty/combobox-content:flex',
        className,
      )}
      {...props}
      render={(partProps: Record<string, unknown>, state: { empty: boolean }) => (
        <EmptyElement props={partProps} empty={state.empty} />
      )}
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

function useComboboxAnchor() {
  return React.useRef<HTMLDivElement | null>(null);
}

function ComboboxChips({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <ChipsPart
      {...props}
      render={slotted('combobox-chips', 'div')}
      className={cn(
        'flex min-h-8 flex-wrap items-center gap-1 rounded-lg border border-input bg-transparent bg-clip-padding px-2.5 py-1 text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-aria-invalid:border-destructive has-aria-invalid:ring-3 has-aria-invalid:ring-destructive/20 has-data-[slot=combobox-chip]:px-1 dark:bg-input/30 dark:has-aria-invalid:border-destructive/50 dark:has-aria-invalid:ring-destructive/40',
        className,
      )}
    />
  );
}

function ComboboxChip({
  className,
  children,
  showRemove = true,
  ...props
}: React.ComponentProps<'div'> & { value: string; showRemove?: boolean }) {
  const { labelOf } = React.useContext(Data);
  const label = typeof children === 'string' ? children : (labelOf?.(props.value) ?? props.value);
  return (
    <ChipPart
      {...props}
      render={slotted('combobox-chip', 'div')}
      className={cn(
        'flex h-[calc(--spacing(5.25))] w-fit items-center justify-center gap-1 rounded-sm bg-muted px-1.5 text-xs font-medium whitespace-nowrap text-foreground has-disabled:pointer-events-none has-disabled:cursor-not-allowed has-disabled:opacity-50 has-data-[slot=combobox-chip-remove]:pr-0',
        className,
      )}
    >
      {children}
      {showRemove && (
        <ChipRemovePart
          aria-label={`Remove ${label}`}
          render={slotted(
            'combobox-chip-remove',
            'button',
            <Button variant="ghost" size="icon-sm" />,
          )}
          className="-ml-1 opacity-50 hover:opacity-100"
        >
          <XIcon className="pointer-events-none" />
        </ChipRemovePart>
      )}
    </ChipPart>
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
      {...props}
      onKeyDown={keyDown}
      render={slotted('combobox-chip-input', 'input')}
      className={cn('min-w-16 flex-1 outline-none', className)}
    />
  );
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
