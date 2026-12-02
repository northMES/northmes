'use client';

import { Radio, RadioGroup as RadioGroupPart, RadioIndicator } from '@ui-sdk/react/radio';
import { cn } from 'cn';
import type * as React from 'react';

type RadioGroupProps = Omit<React.ComponentProps<'div'>, 'defaultValue' | 'onChange'> & {
  value?: string;
  defaultValue?: string;
  /** Called with the value of the radio that was checked. */
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
};

function RadioGroup({ className, onValueChange, ...props }: RadioGroupProps) {
  return (
    <RadioGroupPart
      data-slot="radio-group"
      className={cn('grid w-full gap-2', className)}
      {...props}
      // UI SDK reports null when nothing is checked, which only a form reset or a controller does.
      onValueChange={
        onValueChange && ((value) => (value === null ? undefined : onValueChange(String(value))))
      }
    />
  );
}

type RadioGroupItemProps = Omit<React.ComponentProps<'button'>, 'value' | 'children' | 'type'> & {
  value: string;
};

function RadioGroupItem({ className, onKeyDown, ...props }: RadioGroupItemProps) {
  return (
    <Radio
      // UI SDK keeps its own data-slot, radio, over a prop; the render element's attribute
      // overrides it, so the item keeps the slot name it had.
      render={<button type="button" data-slot="radio-group-item" />}
      className={cn(
        // NorthMES edit: no peer and no disabled: variants. Base UI's radio was a span, which never
        // matched :disabled, so neither a disabled radio nor the label after it dimmed; UI SDK's
        // disabled button would match both (ADR 0094).
        'group/radio-group-item relative flex aspect-square size-4 shrink-0 rounded-full border border-input outline-none group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary dark:data-checked:bg-primary',
        className,
      )}
      {...props}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        // Base UI cancelled Enter on a radio; UI SDK submits the form unless the event is
        // cancelled, so Enter keeps doing nothing.
        if (event.key === 'Enter') event.preventDefault();
      }}
    >
      <RadioIndicator
        render={<span data-slot="radio-group-indicator" />}
        className="flex size-4 items-center justify-center"
      >
        <span className="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-foreground" />
      </RadioIndicator>
    </Radio>
  );
}

export { RadioGroup, RadioGroupItem };
