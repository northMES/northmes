// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatPlantDateTime,
  type PlantPresentation,
  parsePlantDate,
  parsePlantTime,
} from '@northmes/contracts/format';
import { Temporal } from 'temporal-polyfill';

/** The zone belongs in the field label, even during a repeated hour. */
export function startText(epochMs: number, formats: PlantPresentation): string {
  return formatPlantDateTime(epochMs, formats, { zoneName: 'never' });
}

/**
 * A clock time a change of clocks skips moves forward, and one it repeats
 * takes the earlier instant (ADR 0024).
 */
export function startOf(text: string, formats: PlantPresentation): number | undefined {
  const [day, ...clock] = text.trim().split(/\s+/);
  if (!clock.length) return undefined;
  try {
    const date = parsePlantDate(day, formats);
    const time = parsePlantTime(clock.join(' '), formats);
    return Temporal.PlainDateTime.from(`${date}T${time}`).toZonedDateTime(formats.timeZone, {
      disambiguation: 'compatible',
    }).epochMilliseconds;
  } catch {
    return undefined;
  }
}
