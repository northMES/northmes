// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type ReactNode, useId } from 'react';
import { Field, FieldDescription, FieldLabel } from '../../primitives/field.tsx';
import { Input } from '../../primitives/input.tsx';
import { ReadOnlyMark } from '../read-only-mark/index.ts';

export interface ReadOnlyFieldProps {
  /** The visible label, which is also the accessible name. */
  readonly label: string;
  readonly value: string;
  /** The description under the field: where the value comes from and what changes it. */
  readonly hint: ReactNode;
  /** Why the value is read-only, such as "From the ERP": the name of the read-only mark beside the label. */
  readonly tag: string;
  /** What sets the value and where to change it, which the read-only mark opens under its name. */
  readonly reason?: ReactNode;
}

/**
 * A read-only field on a form (design #686 PO5 and #688 MA4): the muted surface, with the lock
 * icon of the read-only mark beside its label that names why, such as From the ERP, and the hint under it that says what
 * sets the value, so the person sees what the next import changes and what stays theirs.
 */
export function ReadOnlyField({ label, value, hint, tag, reason }: ReadOnlyFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <Field>
      <div className="flex flex-wrap items-center gap-1">
        <FieldLabel htmlFor={id} className="block text-xs font-semibold text-foreground">
          {label}
        </FieldLabel>
        <ReadOnlyMark label={tag} reason={reason} />
      </div>
      <Input
        id={id}
        readOnly
        aria-readonly
        value={value}
        aria-describedby={hintId}
        className="bg-muted"
      />
      <FieldDescription id={hintId}>{hint}</FieldDescription>
    </Field>
  );
}
