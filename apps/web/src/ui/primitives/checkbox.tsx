import { CheckboxIndicator, Checkbox as CheckboxPart } from '@ui-sdk/react/checkbox';
import { cn } from 'cn';
import { CheckIcon } from 'lucide-react';
import type * as React from 'react';

type CheckboxProps = Omit<
  React.ComponentProps<'button'>,
  'children' | 'value' | 'defaultChecked' | 'onChange' | 'type'
> & {
  checked?: boolean;
  defaultChecked?: boolean;
  /** Called with the next checked state; the checkbox has no indeterminate state. */
  onCheckedChange?: (checked: boolean) => void;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  value?: string;
};

function Checkbox({ className, onCheckedChange, ...props }: CheckboxProps) {
  return (
    <CheckboxPart
      data-slot="checkbox"
      className={cn(
        // The D1 Checkbox (docs/design/ui/ui-189-tokens.md, Components) on --card with a
        // --foreground hover border and the D1 two-tone focus ring from app.css, with no
        // outline-none and no ring class; invalid adds a 1 px inset beside the ring's inner band.
        // No peer and no disabled: variants: only a Field around a disabled checkbox dims it, and
        // the label after it does not dim, as when the checkbox was a span that never matched
        // :disabled. UI SDK's checkbox is a button, which :disabled would match (ADR 0094).
        'relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input bg-card transition-colors motion-reduce:transition-none hover:border-foreground group-has-disabled/field:opacity-50 group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-x-3 after:-inset-y-2 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary',
        'aria-invalid:border-destructive aria-invalid:shadow-[inset_0_0_0_1px_var(--destructive)] aria-invalid:focus-visible:shadow-[0_0_0_2px_var(--focus-ring),inset_0_0_0_1px_var(--destructive)]',
        className,
      )}
      {...props}
      onCheckedChange={onCheckedChange && ((checked) => onCheckedChange(checked === true))}
    >
      <CheckboxIndicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        <CheckIcon />
      </CheckboxIndicator>
    </CheckboxPart>
  );
}

export { Checkbox };
