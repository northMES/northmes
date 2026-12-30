// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useRef } from 'react';
import { Button } from '../../../../ui/primitives/button.tsx';
import { Field, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';

export function ExceptionMachines({
  names,
  selection,
  onChange,
}: {
  readonly names: ReadonlyMap<string, string>;
  readonly selection: readonly string[];
  readonly onChange: (selection: readonly string[]) => void;
}) {
  const focus = useRef<number | null>(null);
  const selected = new Set(selection);
  const multiple = selection.length > 1;
  const available = names.size > selected.size;
  return (
    <div className="grid min-w-0 gap-2">
      {selection.map((value, index) => {
        const id = `exception-machine-${index}`;
        const label = index ? `Machine ${index + 1}` : 'Machine';
        const missing = value && value !== 'all' && !names.has(value);
        return (
          <div key={id} className="flex items-end gap-2">
            <Field className="min-w-0">
              <FieldLabel htmlFor={id}>{label}</FieldLabel>
              <NativeSelect
                id={id}
                className="w-full"
                required
                value={value}
                ref={(element) => {
                  if (element && focus.current === index) {
                    focus.current = null;
                    element.focus();
                  }
                }}
                onChange={(event) =>
                  onChange(selection.map((item, i) => (i === index ? event.target.value : item)))
                }
              >
                <NativeSelectOption value="" disabled>
                  Choose where to apply
                </NativeSelectOption>
                {!multiple && <NativeSelectOption value="all">Whole plant</NativeSelectOption>}
                {missing && (
                  <NativeSelectOption value={value} disabled>
                    Unavailable: {value}
                  </NativeSelectOption>
                )}
                {Array.from(
                  names,
                  ([key, name]) =>
                    (!selected.has(key) || key === value) && (
                      <NativeSelectOption key={key} value={key}>
                        {name}
                      </NativeSelectOption>
                    ),
                )}
              </NativeSelect>
            </Field>
            {multiple && (
              <Button
                type="button"
                variant="outline"
                aria-label={`Remove ${names.get(value) ?? label}`}
                onClick={() => {
                  focus.current = Math.min(index, selection.length - 2);
                  onChange(selection.filter((_, i) => i !== index));
                }}
              >
                Remove
              </Button>
            )}
          </div>
        );
      })}
      {selection.length === 100 ? (
        <p>Maximum of 100 machines.</p>
      ) : (
        available &&
        selection.every((id) => names.has(id)) && (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              focus.current = selection.length;
              onChange([...selection, '']);
            }}
          >
            Add machine
          </Button>
        )
      )}
    </div>
  );
}
