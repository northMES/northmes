import { TabsList as TabsListPart, TabsPanel, Tabs as TabsPart, TabsTab } from '@ui-sdk/react/tabs';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from 'cn';
import * as React from 'react';

/**
 * Whether an arrow key opens the tab it moves to. Base UI set it on the list; UI SDK sets it on
 * the root, so the list hands its choice up through this context.
 */
const ActivationContext = React.createContext<(activateOnFocus: boolean) => void>(() => undefined);

type TabsProps = Omit<React.ComponentProps<'div'>, 'defaultValue' | 'onChange' | 'dir'> & {
  value?: string;
  defaultValue?: string;
  /** Called with the value of the tab that was opened. */
  onValueChange?: (value: string) => void;
  orientation?: 'horizontal' | 'vertical';
};

function Tabs({ className, orientation = 'horizontal', onValueChange, ...props }: TabsProps) {
  // Base UI's list leaves an arrow key to move focus only, until activateOnFocus is set.
  const [activateOnFocus, setActivateOnFocus] = React.useState(false);
  return (
    <ActivationContext.Provider value={setActivateOnFocus}>
      <TabsPart
        data-slot="tabs"
        className={cn('group/tabs flex gap-2 data-horizontal:flex-col', className)}
        {...props}
        orientation={orientation}
        activation={activateOnFocus ? 'automatic' : 'manual'}
        // UI SDK reports null only when a controller clears the tabs, which no caller does.
        onValueChange={
          onValueChange && ((value) => (value === null ? undefined : onValueChange(value)))
        }
      />
    </ActivationContext.Provider>
  );
}

const tabsListVariants = cva(
  'group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none',
  {
    variants: {
      variant: {
        default: 'bg-muted',
        line: 'gap-1 bg-transparent',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

type TabsListProps = React.ComponentProps<'div'> &
  VariantProps<typeof tabsListVariants> & {
    /** Whether an arrow key opens the tab it moves to; off by default, where Enter or Space opens it. */
    activateOnFocus?: boolean;
  };

function TabsList({
  className,
  variant = 'default',
  activateOnFocus = false,
  ...props
}: TabsListProps) {
  const setActivateOnFocus = React.useContext(ActivationContext);
  React.useLayoutEffect(() => {
    setActivateOnFocus(activateOnFocus);
    return () => setActivateOnFocus(false);
  }, [activateOnFocus, setActivateOnFocus]);
  return (
    <TabsListPart
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  );
}

type TabsTriggerProps = Omit<React.ComponentProps<'button'>, 'value' | 'type'> & {
  value: string;
};

function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  return (
    <TabsTab
      // UI SDK marks the open tab with data-selected and names the part tabs-tab; the classes
      // and the callers key on Base UI's data-active and the tabs-trigger slot, so the render
      // element sets both.
      render={(partProps, state) => (
        <button
          {...partProps}
          type="button"
          data-slot="tabs-trigger"
          data-active={state.selected ? '' : undefined}
        />
      )}
      className={cn(
        "relative inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 text-sm font-medium whitespace-nowrap text-foreground/60 transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 aria-disabled:pointer-events-none aria-disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-sm group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        'group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent',
        'data-active:bg-background data-active:text-foreground dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground',
        'after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100',
        className,
      )}
      {...props}
    />
  );
}

type TabsContentProps = Omit<React.ComponentProps<'div'>, 'hidden'> & {
  value: string;
  /** Whether the panel stays in the page, hidden, while its tab is closed. */
  keepMounted?: boolean;
};

function TabsContent({ className, ...props }: TabsContentProps) {
  return (
    <TabsPanel
      // UI SDK names the part tabs-panel; the render element keeps the tabs-content slot. It also
      // keeps two things Base UI did: the open panel is always a tab stop (UI SDK makes it one only
      // when it holds nothing focusable), and the panel of a tab that closed is hidden at once
      // (UI SDK keeps it shown until every animation in it ends, which a skeleton's pulse never does).
      render={(partProps, state) => (
        <div
          {...partProps}
          data-slot="tabs-content"
          tabIndex={state.selected ? 0 : -1}
          hidden={state.selected ? partProps.hidden : (partProps.hidden ?? true)}
        />
      )}
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger, tabsListVariants };
