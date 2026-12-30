// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  formatPlantDate,
  formatPlantDateTime,
  formatPlantDay,
  formatPlantTime,
  type PlantTimeOptions,
} from '@northmes/contracts/format';
import { usePresentation } from '@northmes/ui';
import { useMemo } from 'react';

export interface PlantTime {
  readonly timeZone: string;
  formatDate(value: string | number): string;
  formatDay(value: string | number): string;
  formatTime(value: string | number, options?: PlantTimeOptions): string;
  formatDateTime(value: string | number, options?: PlantTimeOptions): string;
}

/** Bound formatters for callers such as table cells that cannot call hooks themselves. */
export function usePlantTime(): PlantTime {
  const presentation = usePresentation();
  return useMemo<PlantTime>(() => {
    const plant = { ...presentation, timeZone: presentation.timeZone ?? 'UTC' };
    return {
      timeZone: plant.timeZone,
      formatDate: (value) => formatPlantDate(value, plant),
      formatDay: (value) => formatPlantDay(value, plant),
      formatTime: (value, options) => formatPlantTime(value, plant, options),
      formatDateTime: (value, options) => formatPlantDateTime(value, plant, options),
    };
  }, [presentation]);
}
