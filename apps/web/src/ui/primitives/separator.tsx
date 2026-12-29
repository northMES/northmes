import { Separator as SeparatorPart } from '@ui-sdk/react/separator';
import { cn } from 'cn';
import type * as React from 'react';

type SeparatorProps = Omit<React.ComponentProps<'div'>, 'children'> & {
  orientation?: 'horizontal' | 'vertical';
  'data-slot'?: string;
};

function Separator({
  className,
  orientation = 'horizontal',
  'data-slot': slot = 'separator',
  ...props
}: SeparatorProps) {
  return (
    <SeparatorPart
      // UI SDK keeps its own data-slot over a prop; an attribute on the render element overrides
      // it, so a wrapper such as SidebarSeparator keeps its slot name.
      render={<div data-slot={slot} />}
      orientation={orientation}
      className={cn(
        'shrink-0 bg-border data-horizontal:h-px data-horizontal:w-full data-vertical:w-px data-vertical:self-stretch',
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
