// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { z } from 'zod';

export const pinnedLocale = 'en-GB-u-ca-gregory-nu-latn';
export const dateFormat = z.enum(['iso', 'dmyDot', 'dmySlash', 'mdySlash']);
export const hourCycle = z.enum(['h23', 'h12']);
export const numberFormat = z.enum(['spaceComma', 'commaPoint', 'pointComma']);

export interface Presentation {
  readonly dateFormat: z.infer<typeof dateFormat>;
  readonly hourCycle: z.infer<typeof hourCycle>;
  readonly numberFormat: z.infer<typeof numberFormat>;
}

export const DEFAULT_PRESENTATION: Presentation = Object.freeze({
  dateFormat: 'iso',
  hourCycle: 'h23',
  numberFormat: 'spaceComma',
});

/** The plant supplies the zone separately from the three settings. */
export interface PlantPresentation extends Presentation {
  readonly timeZone: string;
}
