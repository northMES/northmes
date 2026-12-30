// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import {
  DEFAULT_PRESENTATION,
  dateFormat,
  hourCycle,
  numberFormat,
} from '@northmes/contracts/format';
import { expect, it } from 'vitest';

it('E04-S07 restricts presentation to the supported layouts and defaults', () => {
  expect(dateFormat.options).toEqual(['iso', 'dmyDot', 'dmySlash', 'mdySlash']);
  expect(hourCycle.options).toEqual(['h23', 'h12']);
  expect(numberFormat.options).toEqual(['spaceComma', 'commaPoint', 'pointComma']);
  expect(DEFAULT_PRESENTATION).toEqual({
    dateFormat: 'iso',
    hourCycle: 'h23',
    numberFormat: 'spaceComma',
  });
});
