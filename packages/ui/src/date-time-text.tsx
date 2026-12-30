// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { formatPlantDateTime } from '@northmes/contracts/format';
import { usePresentation } from './presentation.tsx';

export function DateTimeText({ value }: { value: string | number }) {
  const presentation = usePresentation();
  const { timeZone } = presentation;
  const browserZone = Temporal.Now.timeZoneId();
  // Compare both zones at one instant so aliases match even across clock changes.
  const zoneLabel =
    timeZone !== undefined &&
    timeZone !== browserZone &&
    !new Temporal.ZonedDateTime(0n, timeZone).equals(new Temporal.ZonedDateTime(0n, browserZone));
  const text = formatPlantDateTime(
    value,
    { ...presentation, timeZone: timeZone ?? 'UTC' },
    { zoneLabel },
  );
  return (
    <time dateTime={typeof value === 'string' ? value : new Date(value).toISOString()}>{text}</time>
  );
}
