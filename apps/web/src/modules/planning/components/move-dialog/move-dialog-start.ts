// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatPlantDateTime,
  type PlantPresentation,
  parsePlantDate,
  parsePlantTime,
} from '@northmes/contracts/format';
import { resolveLocalDateTime } from '@northmes/planning-domain';

/** The zone belongs in the field label, even during a repeated hour. */
export function startText(epochMs: number, formats: PlantPresentation): string {
  return formatPlantDateTime(epochMs, formats, { zoneName: 'never' });
}

/** Use the first instant after a gap or the first occurrence of a repeated time (ADR 0024). */
export function startOf(text: string, formats: PlantPresentation): number | undefined {
  const [day, ...clock] = text.trim().split(/\s+/);
  if (!clock.length) return undefined;
  try {
    const date = parsePlantDate(day, formats);
    const time = parsePlantTime(clock.join(' '), formats);
    return resolveLocalDateTime(formats.timeZone, `${date}T${time}`);
  } catch {
    return undefined;
  }
}
