// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { Unit } from '@northmes/contracts';
import { formatMeasure, measureAccessibleName } from '@northmes/contracts/format';
import { usePresentation } from './presentation.tsx';

export function MeasureText({ value, unit }: { value: number | string; unit: Unit }) {
  const presentation = usePresentation();
  return (
    <span role="img" aria-label={measureAccessibleName(value, unit, presentation)}>
      {formatMeasure(value, unit, presentation)}
    </span>
  );
}
