'use client';

import {
  CollapsiblePanel,
  Collapsible as CollapsiblePart,
  CollapsibleTrigger as CollapsibleTriggerPart,
} from '@ui-sdk/react/collapsible';
import * as React from 'react';

/**
 * Whether the panel is open. Base UI marked the trigger with data-panel-open, which callers' chevrons
 * key on; UI SDK marks it with data-open, so the trigger sets data-panel-open from this.
 */
const OpenContext = React.createContext(false);

type CollapsibleProps = Omit<React.ComponentProps<'div'>, 'onChange'> & {
  open?: boolean;
  defaultOpen?: boolean;
  /** Called with the next open state. */
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  /** An element to render in place of the div, with the collapsible's props merged in. */
  render?: React.ReactElement;
};

function Collapsible({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  ...props
}: CollapsibleProps) {
  const [ownOpen, setOwnOpen] = React.useState(defaultOpen);
  const open = openProp ?? ownOpen;
  return (
    <OpenContext.Provider value={open}>
      <CollapsiblePart
        data-slot="collapsible"
        {...props}
        open={open}
        onOpenChange={(next) => {
          if (openProp === undefined) setOwnOpen(next);
          onOpenChange?.(next);
        }}
      />
    </OpenContext.Provider>
  );
}

type CollapsibleTriggerProps = React.ComponentProps<'button'> & {
  /** An element to render in place of the button, with the trigger's props merged in. */
  render?: React.ReactElement;
};

function CollapsibleTrigger(props: CollapsibleTriggerProps) {
  const open = React.useContext(OpenContext);
  return (
    <CollapsibleTriggerPart
      data-slot="collapsible-trigger"
      data-panel-open={open ? '' : undefined}
      {...props}
    />
  );
}

type CollapsibleContentProps = Omit<React.ComponentProps<'div'>, 'hidden'> & {
  /** Whether the panel stays in the page, hidden, while closed. */
  keepMounted?: boolean;
};

function CollapsibleContent(props: CollapsibleContentProps) {
  return (
    // UI SDK names the part collapsible-panel; the render element keeps the collapsible-content slot.
    <CollapsiblePanel render={<div data-slot="collapsible-content" />} {...props} />
  );
}

export { Collapsible, CollapsibleContent, CollapsibleTrigger };
