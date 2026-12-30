// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime } from '@northmes/contracts/format';
import { usePresentation } from './presentation.tsx';

export function DateTimeText({ value }: { value: string | number }) {
  const presentation = usePresentation();
  const { timeZone } = presentation;
  const zoneLabel = timeZone !== undefined && timeZone !== Temporal.Now.timeZoneId();
  const text = formatPlantDateTime(
    value,
    { ...presentation, timeZone: timeZone ?? 'UTC' },
    { zoneLabel },
  );
  return (
    <time dateTime={typeof value === 'string' ? value : new Date(value).toISOString()}>{text}</time>
  );
}
