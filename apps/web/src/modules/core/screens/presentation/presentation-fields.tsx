// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  DEFAULT_PRESENTATION,
  formatNumber,
  formatPlantDate,
  formatPlantTime,
  type Presentation,
} from '@northmes/contracts/format';
import { presentationSettings } from '@northmes/core-contracts';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { Field, FieldDescription, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import type { CorePresentationSettingsQuery } from './presentation-settings.graphql.ts';

export type Formats = CorePresentationSettingsQuery['corePresentationSettings'];
type Key = keyof Presentation;
export type Changes = Partial<Record<Key, string | null>>;

function example(key: Key, value: string) {
  const formats = {
    ...DEFAULT_PRESENTATION,
    ...presentationSettings.parse({ [key]: value }),
    timeZone: 'UTC',
  };
  switch (key) {
    case 'dateFormat':
      return formatPlantDate('2026-10-25', formats);
    case 'hourCycle':
      return formatPlantTime('14:05', formats);
    case 'numberFormat':
      return formatNumber(1234.5, formats);
  }
}

interface Props {
  readonly company: boolean;
  readonly rules: Formats['rules'];
  readonly changes: Changes;
  readonly onChange: (changes: Changes) => void;
}

export function PresentationFields({ company, rules, changes, onChange }: Props) {
  const scope = company ? 'company' : 'plant';
  return presentationSettings.keyof().options.map((key) => {
    const field = presentationSettings.shape[key];
    const meta = field.meta();
    const rule = rules.find((item) => item.key === key);
    const inherited = company ? null : rule?.companyValue;
    const fallback = inherited ?? DEFAULT_PRESENTATION[key];
    const own = rule?.source === scope ? rule.value : null;
    const value = changes[key] === undefined ? own : changes[key];
    const source = value ? scope : inherited ? 'company' : 'default';
    const id = fieldId(key);
    return (
      <Field key={key}>
        <FieldLabel htmlFor={id}>{String(meta?.label)}</FieldLabel>
        <NativeSelect
          id={id}
          name={key}
          aria-describedby={`${id}-hint`}
          value={value ?? ''}
          className="w-full max-w-sm"
          onChange={(event) => {
            const next = { ...changes };
            const choice = event.target.value || null;
            if (choice === own) delete next[key];
            else next[key] = choice;
            onChange(next);
          }}
        >
          <NativeSelectOption value="">
            {inherited ? 'Use company value' : 'Use default'}: {example(key, fallback)}
          </NativeSelectOption>
          {field.unwrap().options.map((option) => (
            <NativeSelectOption key={option} value={option}>
              {example(key, option)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription id={`${id}-hint`}>
          {meta?.description} Source: {source}.
        </FieldDescription>
      </Field>
    );
  });
}
