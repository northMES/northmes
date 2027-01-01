// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { isExamplePlant } from '../../src/example-plants.ts';

describe('E06-S13 example records in the web boot response', () => {
  const company = '019a0000-0000-7000-8000-00000000c001';
  const first = '019a0000-0000-7000-8000-00000000a001';
  const second = '019a0000-0000-7000-8000-00000000a002';
  const other = '019a0000-0000-7000-8000-00000000a003';

  it('does not opt in a production server even with the seed IDs', () => {
    expect(isExamplePlant('production', company, first)).toBe(false);
    expect(isExamplePlant('production', company, second)).toBe(false);
  });

  it('opts in only the two seed plants in the seed company on the development server', () => {
    expect(isExamplePlant('development', company, first)).toBe(true);
    expect(isExamplePlant('development', company, second)).toBe(true);
    expect(isExamplePlant('development', company, other)).toBe(false);
    expect(isExamplePlant('development', other, first)).toBe(false);
  });
});
