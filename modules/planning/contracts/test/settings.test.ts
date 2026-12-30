// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { planningSettings, resolvePlanningSettings } from '../src/index.ts';

describe('E07-S08 planning settings', () => {
  it('refuses unknown rules and values outside the planning limits', () => {
    for (const input of [
      { timeZone: 'UTC' },
      { frozenHours: -1 },
      { planningFactor: 0 },
      { planningFactor: 2.1 },
      { deadlineRule: 'noon' },
    ]) {
      expect(planningSettings.safeParse(input).success).toBe(false);
    }
  });

  it('uses the recorded defaults and leaves the frozen window and factor unset', () => {
    expect(resolvePlanningSettings({}, {}).values).toEqual({
      boardBlockFields: ['article', 'quantity', 'end'],
      boardHoverFields: [
        'operation',
        'article',
        'quantity',
        'setupStart',
        'end',
        'machine',
        'orderDeadline',
        'status',
        'customer',
      ],
      planningFactorSource: 'oeeTarget',
      leadTimeBasis: 'elapsed',
      retoolOverlapsLeadTime: true,
      deadlineRule: 'startOfDay',
      toolOverridesCycleTime: false,
    });
  });
});
