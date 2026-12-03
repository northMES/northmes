import {
  MenuCheckboxItem,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  Menu as MenuPart,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import { cn } from 'cn';
import { CheckIcon, ChevronRightIcon } from 'lucide-react';
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { reportUncaught } from '#ui/lib/report-uncaught.ts';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';

type Side = 'top' | 'right' | 'bottom' | 'left';
type Align = 'start' | 'center' | 'end';

// Whether the menu is open, whether UI SDK opened it (a trigger's press or key), in which case
// UI SDK moves focus itself, and how many triggers it has; a menu its caller opens through `open`
// takes focus on its content.
const MenuState = React.createContext<{
  open: boolean;
  openedByMenu: React.RefObject<boolean>;
  triggers: React.RefObject<number>;
}>({
  open: false,
  openedByMenu: { current: false },
  triggers: { current: 0 },
});

type DropdownMenuProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  /**
   * True (the default) consumes a press outside the menu while closing it, as Base UI's modal menu
   * did; false lets the press reach what it hit.
   */
  modal?: boolean;
  children?: React.ReactNode;
};

// Tab closes the menu, as with Base UI: UI SDK's modal true would keep Tab inside, so the menu is
// modal for the pointer only. The press outside that closes it reaches nothing, as with Base UI's
// modal menu: UI SDK prevents the pointerdown and swallows the pointer's click after it, and leaves
// a keyboard's click (detail 0) alone. Base UI also locked the page's scroll while its menu was
// open.
function DropdownMenu({
  open: openProp,
  defaultOpen,
  onOpenChange,
  modal = true,
  children,
  ...props
}: DropdownMenuProps) {
  const [ownOpen, setOwnOpen] = React.useState(defaultOpen ?? false);
  const open = openProp ?? ownOpen;
  const openedByMenu = React.useRef(false);
  const triggers = React.useRef(0);
  React.useEffect(() => {
    if (!open) openedByMenu.current = false;
  }, [open]);
  const state = React.useMemo(() => ({ open, openedByMenu, triggers }), [open]);
  return (
    <MenuPart
      modal={modal ? 'pointer' : false}
      open={openProp}
      defaultOpen={defaultOpen}
      onOpenChange={(next) => {
        openedByMenu.current = next;
        if (next) {
          setOwnOpen(true);
          onOpenChange?.(true);
          return;
        }
        // The content reads its final focus as the menu closes: it renders closed before UI SDK
        // moves focus.
        ReactDOM.flushSync(() => {
          setOwnOpen(false);
          onOpenChange?.(false);
        });
      }}
      {...props}
    >
      <MenuState.Provider value={state}>{children}</MenuState.Provider>
    </MenuPart>
  );
}

// Base UI's menu needed a portal part; UI SDK renders the content in the top layer, in the body.
function DropdownMenuPortal({ children }: { children?: React.ReactNode }) {
  return children;
}

type DropdownMenuTriggerProps = React.ComponentProps<'button'> & {
  /**
   * An element to render in place of the button, with the trigger's props merged in, or a function
   * of those props that returns the element.
   */
  render?: RenderProp;
  /**
   * Base UI's hint: false when the render element is no native button, which then gets no
   * `type="button"`. Default true.
   */
  nativeButton?: boolean;
};

// The trigger keeps Base UI's data-popup-open while its menu is open, which the sidebar's buttons
// style. A native button gets type="button", as with Base UI, unless the caller's element sets its
// own type; its own ref and UI SDK's both get the node.
function DropdownMenuTrigger({ render, nativeButton = true, ...props }: DropdownMenuTriggerProps) {
  const { triggers } = React.useContext(MenuState);
  React.useEffect(() => {
    triggers.current += 1;
    return () => {
      triggers.current -= 1;
    };
  }, [triggers]);
  return (
    <MenuTrigger
      {...props}
      render={(partProps: Record<string, unknown>) => {
        const { type, ...own } = partProps;
        const open = own['data-open'] !== undefined && own['data-open'] !== false;
        const withState = {
          ...own,
          'data-slot': 'dropdown-menu-trigger',
          'data-popup-open': open ? '' : undefined,
        };
        return (
          <PartElement
            tag="button"
            props={nativeButton ? { ...withState, type } : withState}
            render={render}
          />
        );
      }}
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

// UI SDK sets its own data-slot on each part; the element keeps the NorthMES one.
function slotted(slot: string, tag: keyof React.JSX.IntrinsicElements, render?: RenderProp) {
  return (partProps: Record<string, unknown>) => (
    <PartElement tag={tag} props={{ ...partProps, 'data-slot': slot }} render={render} />
  );
}

/**
 * Base UI's final focus: true for the trigger, false for nowhere, or an element, a ref or a function
 * that returns one of them.
 */
type FinalFocus =
  | boolean
  | React.RefObject<HTMLElement | null>
  | (() => HTMLElement | boolean | null | undefined);

type DropdownMenuContentProps = React.ComponentProps<'div'> & {
  side?: Side;
  align?: Align;
  sideOffset?: number;
  alignOffset?: number;
  /** NorthMES edit: an element to open from, for a menu that opens from a grid cell without a trigger. */
  anchor?: Element | null;
  finalFocus?: FinalFocus;
};

const contentClasses =
  'z-50 max-h-(--available-height) w-(--anchor-width) min-w-32 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 outline-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:overflow-hidden data-closed:fade-out-0 data-closed:zoom-out-95';

function mergeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.RefObject<T | null>).current = node;
    }
  };
}

// The element a function or ref final focus answers with, or none.
function finalFocusElement(finalFocus: FinalFocus | undefined) {
  if (finalFocus === undefined || typeof finalFocus === 'boolean') return undefined;
  const target = typeof finalFocus === 'function' ? finalFocus() : finalFocus.current;
  return target instanceof HTMLElement ? target : undefined;
}

// Where focus goes after the menu closes, in UI SDK's terms. The caller's function or ref is read as
// the menu closes, during the closing render, and a function that answers false leaves focus where
// it is, as Base UI's did: UI SDK takes "none" only as the prop, not from a function. A function
// final focus therefore runs while the menu renders closed, and reads what its caller set before.
function finalFocusOf(finalFocus: FinalFocus | undefined, open: boolean) {
  if (finalFocus === undefined || finalFocus === true) return 'trigger' as const;
  if (finalFocus === false) return 'none' as const;
  if (open) return 'trigger' as const;
  const target = typeof finalFocus === 'function' ? finalFocus() : finalFocus.current;
  if (target === false) return 'none' as const;
  return target instanceof HTMLElement ? target : ('trigger' as const);
}

// In the body, as Base UI's portal put it: in place, a menu inside a grid row or a tree row would be
// the row's child in the page, under the row's styles and selectors. React passes the menu's events
// on to the components around its trigger either way, so a row that must not hear the menu's
// presses stops them itself. Escape that closes the menu goes no further, as with Base UI: the
// Escape stacks of the board and the Gantt would act on the same key.
function DropdownMenuContent({
  align = 'start',
  alignOffset = 0,
  side = 'bottom',
  sideOffset = 4,
  anchor,
  finalFocus,
  className,
  onKeyDown,
  ref,
  ...props
}: DropdownMenuContentProps) {
  const { open, openedByMenu, triggers } = React.useContext(MenuState);
  const own = React.useRef<HTMLDivElement>(null);
  // A menu its caller opens through `open`, with a trigger or without one, takes focus on itself,
  // as Base UI's did; UI SDK moves focus only for a menu it opened.
  React.useEffect(() => {
    const node = own.current;
    if (!open || openedByMenu.current || node === null) return;
    if (!node.contains(document.activeElement)) node.focus();
  }, [open, openedByMenu]);
  return (
    <MenuContent
      ref={mergeRefs(own, ref)}
      side={side}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      anchor={anchor ?? undefined}
      finalFocus={finalFocusOf(finalFocus, open)}
      container={document.body}
      render={slotted('dropdown-menu-content', 'div')}
      className={cn(contentClasses, className)}
      {...props}
      onKeyDown={(event: React.KeyboardEvent<HTMLDivElement>) => {
        onKeyDown?.(event);
        if (event.key === 'Escape') event.stopPropagation();
        // UI SDK closes the menu on Tab and moves focus on from the trigger; a menu without one would
        // leave focus in its closing content in the body, so once UI SDK has closed it, Tab goes to
        // the menu's final focus, or to its anchor, in place of the browser's next tab stop.
        if (event.key === 'Tab' && triggers.current === 0 && !event.defaultPrevented) {
          const target =
            finalFocusElement(finalFocus) ?? (anchor instanceof HTMLElement ? anchor : undefined);
          if (target === undefined) return;
          const native = event.nativeEvent;
          const after = (seen: Event) => {
            window.removeEventListener('keydown', after);
            if (seen !== native) return;
            seen.preventDefault();
            target.focus();
          };
          window.addEventListener('keydown', after);
        }
      }}
    />
  );
}

// True for a label after the first in its group.
const LaterLabel = React.createContext(false);

// UI SDK gives every label of a group the same id, the one the group is labelled by, while Base UI
// let a group hold more labels (the Gantt row menu's reasons). The first label names the group; a
// later one renders as a plain element with the label's look.
function DropdownMenuGroup({ children, ...props }: React.ComponentProps<'div'>) {
  let labels = 0;
  const marked = React.Children.map(children, (child) => {
    if (!React.isValidElement(child) || child.type !== DropdownMenuLabel) return child;
    labels += 1;
    return labels === 1 ? child : <LaterLabel.Provider value>{child}</LaterLabel.Provider>;
  });
  return (
    <MenuGroup {...props} render={slotted('dropdown-menu-group', 'div')}>
      {marked}
    </MenuGroup>
  );
}

const labelClasses = 'px-1.5 py-1 text-xs font-medium text-muted-foreground data-inset:pl-7';

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<'div'> & {
  inset?: boolean;
}) {
  const later = React.useContext(LaterLabel);
  if (later) {
    return (
      <div
        data-slot="dropdown-menu-label"
        data-inset={inset}
        className={cn(labelClasses, className)}
        {...props}
      />
    );
  }
  return (
    <MenuGroupLabel
      render={slotted('dropdown-menu-label', 'div')}
      data-inset={inset}
      className={cn(labelClasses, className)}
      {...props}
    />
  );
}

// Runs a caller's handler from UI SDK's onSelect. UI SDK catches what it throws and keeps it in the
// item's state, so the error is reported to the window, as it was when Base UI left it alone, and
// the menu stays open, as Base UI's throw stopped its close. The handler's result stays out, so no
// item turns pending.
function selected(handler: ((event: Event) => void) | undefined) {
  return (
    handler &&
    ((event: Event) => {
      try {
        handler(event);
      } catch (error) {
        event.preventDefault();
        reportUncaught(error);
      }
    })
  );
}

type ItemProps = Omit<React.ComponentProps<'div'>, 'onClick' | 'onSelect'> & {
  /**
   * Runs when the item is chosen by a click, Enter or Space, with the DOM event that chose it.
   * `event.preventDefault()` keeps the menu open.
   */
  onClick?: (event: Event) => void;
  disabled?: boolean;
  /** Whether choosing the item closes the menu. Default true. */
  closeOnClick?: boolean;
  /** An element to render in place of the div, such as a link, with the item's props merged in. */
  render?: RenderProp;
  /** The text typeahead matches, when the content isn't plain text. */
  label?: string;
  inset?: boolean;
  variant?: 'default' | 'destructive';
};

// NorthMES edit: keyboard focus adds a 2 px inset --focus-outline to --accent, in place of the D1
// ring's outer band (D2 build notes, Tokens: menu items; WCAG 1.4.11).
function DropdownMenuItem({
  className,
  inset,
  variant = 'default',
  onClick,
  closeOnClick,
  render,
  ...props
}: ItemProps) {
  return (
    <MenuItem
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "group/dropdown-menu-item relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus-outline focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 data-[variant=destructive]:focus:text-destructive dark:data-[variant=destructive]:focus:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 data-[variant=destructive]:*:[svg]:text-destructive",
        className,
      )}
      {...props}
      closeOnSelect={closeOnClick}
      onSelect={selected(onClick)}
      render={slotted('dropdown-menu-item', 'div', render)}
    />
  );
}

type DropdownMenuSubProps = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
  children?: React.ReactNode;
};

function DropdownMenuSub({ onOpenChange, ...props }: DropdownMenuSubProps) {
  return <MenuSub onOpenChange={onOpenChange && ((open) => onOpenChange(open))} {...props} />;
}

// NorthMES edit: keyboard focus adds a 2 px inset --focus-outline to --accent, in place of the D1
// ring's outer band (D2 build notes, Tokens: menu items; WCAG 1.4.11).
function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  inset?: boolean;
  disabled?: boolean;
}) {
  return (
    <MenuSubTrigger
      render={slotted('dropdown-menu-sub-trigger', 'div')}
      data-inset={inset}
      className={cn(
        "flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none focus:bg-accent focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus-outline focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-inset:pl-7 data-popup-open:bg-accent data-popup-open:text-accent-foreground data-open:bg-accent data-open:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </MenuSubTrigger>
  );
}

// A submenu stays inside its parent menu's content, which UI SDK keeps in the top layer.
function DropdownMenuSubContent({
  align = 'start',
  alignOffset = -3,
  side = 'right',
  sideOffset = 0,
  className,
  ...props
}: Omit<DropdownMenuContentProps, 'anchor' | 'finalFocus'>) {
  return (
    <MenuSubContent
      side={side}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      render={slotted('dropdown-menu-sub-content', 'div')}
      className={cn(
        contentClasses,
        'w-auto min-w-[96px] rounded-lg bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
        className,
      )}
      {...props}
    />
  );
}

type CheckboxItemProps = Omit<React.ComponentProps<'div'>, 'onSelect' | 'defaultChecked'> & {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  /** Whether toggling the item closes the menu. Default false. */
  closeOnClick?: boolean;
  label?: string;
  inset?: boolean;
};

// NorthMES edit: keyboard focus adds a 2 px inset --focus-outline to --accent, in place of the D1
// ring's outer band (D2 build notes, Tokens: menu items; WCAG 1.4.11).
function DropdownMenuCheckboxItem({
  className,
  children,
  inset,
  onCheckedChange,
  closeOnClick,
  ...props
}: CheckboxItemProps) {
  // UI SDK names each checkbox item for the menu's own onCheckedChange, which NorthMES does not use.
  const value = React.useId();
  return (
    <MenuCheckboxItem
      render={slotted('dropdown-menu-checkbox-item', 'div')}
      data-inset={inset}
      className={cn(
        "relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus-outline focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      value={value}
      {...props}
      closeOnSelect={closeOnClick}
      onCheckedChange={onCheckedChange && ((checked) => onCheckedChange(checked))}
    >
      <span
        className="pointer-events-none absolute right-2 flex items-center justify-center"
        data-slot="dropdown-menu-checkbox-item-indicator"
      >
        <MenuItemIndicator>
          <CheckIcon />
        </MenuItemIndicator>
      </span>
      {children}
    </MenuCheckboxItem>
  );
}

type RadioGroupProps<Value extends string> = Omit<
  React.ComponentProps<'div'>,
  'defaultValue' | 'onChange'
> & {
  value?: Value | null;
  defaultValue?: Value | null;
  onValueChange?: (value: Value) => void;
};

function DropdownMenuRadioGroup<Value extends string = string>({
  onValueChange,
  ...props
}: RadioGroupProps<Value>) {
  return (
    <MenuRadioGroup<Value>
      render={slotted('dropdown-menu-radio-group', 'div')}
      {...props}
      onValueChange={onValueChange && ((value) => onValueChange(value))}
    />
  );
}

type RadioItemProps = Omit<React.ComponentProps<'div'>, 'onSelect'> & {
  value: string;
  disabled?: boolean;
  /** Whether choosing the item closes the menu. Default false. */
  closeOnClick?: boolean;
  label?: string;
  inset?: boolean;
};

// NorthMES edit: keyboard focus adds a 2 px inset --focus-outline to --accent, in place of the D1
// ring's outer band (D2 build notes, Tokens: menu items; WCAG 1.4.11).
function DropdownMenuRadioItem({
  className,
  children,
  inset,
  closeOnClick,
  ...props
}: RadioItemProps) {
  return (
    <MenuRadioItem
      render={slotted('dropdown-menu-radio-item', 'div')}
      data-inset={inset}
      className={cn(
        "relative flex cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-focus-outline focus:text-accent-foreground focus:**:text-accent-foreground data-inset:pl-7 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
      closeOnSelect={closeOnClick}
    >
      <span
        className="pointer-events-none absolute right-2 flex items-center justify-center"
        data-slot="dropdown-menu-radio-item-indicator"
      >
        <MenuItemIndicator>
          <CheckIcon />
        </MenuItemIndicator>
      </span>
      {children}
    </MenuRadioItem>
  );
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <MenuSeparator
      render={slotted('dropdown-menu-separator', 'div')}
      className={cn('-mx-1 my-1 h-px bg-border', className)}
      {...props}
    />
  );
}

function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn(
        'ml-auto text-xs tracking-widest text-muted-foreground group-focus/dropdown-menu-item:text-accent-foreground',
        className,
      )}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
};
