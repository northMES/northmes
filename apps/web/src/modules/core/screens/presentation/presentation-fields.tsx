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
import type { SettingsEditor } from '@northmes/ui';
import { fieldId } from '../../../../ui/lib/field-id.ts';
import { Field, FieldDescription, FieldLabel } from '../../../../ui/primitives/field.tsx';
import { NativeSelect, NativeSelectOption } from '../../../../ui/primitives/native-select.tsx';
import type { CorePresentationSettingsQuery } from './presentation-settings.graphql.ts';

export type Formats = CorePresentationSettingsQuery['corePresentationSettings'];
type Key = keyof Presentation;

const dateOrder = {
  iso: 'year first (ISO)',
  dmyDot: 'day first with dots',
  dmySlash: 'day first with slashes',
  mdySlash: 'month first with slashes',
};
const clockCycle = { h23: '24-hour', h12: '12-hour' };
const separators = {
  spaceComma: 'space and comma',
  commaPoint: 'comma and point',
  pointComma: 'point and comma',
};

function example(key: Key, value: string) {
  const formats = {
    ...DEFAULT_PRESENTATION,
    ...presentationSettings.parse({ [key]: value }),
    timeZone: 'UTC',
  };
  switch (key) {
    case 'dateFormat':
      return `${formatPlantDate('2026-10-25', formats)}, ${dateOrder[formats.dateFormat]}`;
    case 'hourCycle':
      return `${clockCycle[formats.hourCycle]}, ${formatPlantTime('14:05', formats)}`;
    case 'numberFormat':
      return `${formatNumber(1234.5, formats)}, ${separators[formats.numberFormat]}`;
  }
}

interface Props {
  readonly company: boolean;
  readonly rules: Formats['rules'];
  readonly editor: SettingsEditor;
  readonly onChange: () => void;
}

export function PresentationFields({ company, rules, editor, onChange }: Props) {
  return presentationSettings.keyof().options.map((key) => {
    const field = presentationSettings.shape[key];
    const meta = field.meta();
    const rule = rules.find((item) => item.key === key);
    const inherited = company ? null : rule?.companyValue;
    const fallback = inherited ?? DEFAULT_PRESENTATION[key];
    const id = fieldId(key);
    return (
      <Field key={key}>
        <FieldLabel htmlFor={id}>{String(meta?.label)}</FieldLabel>
        <NativeSelect
          id={id}
          name={key}
          aria-describedby={`${id}-hint`}
          value={String(editor.own[key] ?? '')}
          className="w-full max-w-sm"
          onChange={(event) => {
            editor.change(key, event.target.value || null);
            onChange();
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
          {meta?.description} Source: {editor.sources[key]}.
        </FieldDescription>
      </Field>
    );
  });
}
