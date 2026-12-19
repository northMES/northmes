// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { defineCommandContract, defineEventContract } from '@northmes/contracts';
import { z } from 'zod';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const span = z.strictObject({ start: clock, end: clock });
const shift = span
  .extend({
    isoWeekday: z.int().min(1).max(7),
    label: z.string().trim().min(1).max(80).optional(),
    breaks: z.array(span).max(48),
  })
  .refine(({ start, end, breaks }) => {
    // Sorting relative to shift start puts the part after midnight last.
    const at = (time: string) => `${time < start ? 1 : 0}${time}`;
    return start !== end && breaks.every((b) => at(b.start) < at(b.end) && at(b.end) <= at(end));
  }, 'Shifts must be shorter than a day and contain each break.');

export const calendarWeeks = z
  .array(z.array(shift).max(168))
  .min(1)
  .max(53)
  .refine((weeks) => weeks.some((week) => week.length > 0), 'Enter at least one shift.');
export type CalendarShift = z.output<typeof shift>;

const pattern = z.object({
  effectiveFrom: z.iso
    .date()
    .refine((day) => !day.startsWith('0000'))
    .describe('First local shift start date, YYYY-MM-DD.'),
  weekRule: z
    .string()
    .regex(/^(anchored|isoParity)$/)
    .optional()
    .describe('anchored by default. isoParity requires two weeks, odd then even.'),
  weeksJson: z
    .string()
    .max(250000)
    .describe(
      'JSON array of weeks. Each week lists shifts with isoWeekday (1 to 7), start, end, optional label and breaks with start and end. Times are HH:mm.',
    ),
  confirmed: z.boolean().optional().describe('Confirm a start on a day other than Monday.'),
});

export const createCalendarVersion = defineCommandContract({
  name: 'core.createCalendarVersion',
  description: 'Add a calendar version at this plant. Needs core.calendar:manage.',
  target: 'new',
  permission: 'core.calendar:manage',
  fields: pattern.extend({
    calendarId: z
      .uuid()
      .optional()
      .describe('Existing calendar. Omit for the default or to create a named calendar.'),
    calendarName: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .optional()
      .describe('Name for a new calendar. The first is the plant default.'),
    timeZone: z.string().max(100).optional().describe('IANA time zone, required on first setup.'),
    productionDayStart: clock
      .optional()
      .describe('Local production day start, HH:mm, required on first setup.'),
  }),
});

export const updateCalendarVersion = defineCommandContract({
  name: 'core.updateCalendarVersion',
  description: 'Replace a future calendar version at this plant. Needs core.calendar:manage.',
  target: 'existing',
  permission: 'core.calendar:manage',
  fields: pattern,
});

export const setEquipmentCalendar = defineCommandContract({
  name: 'core.setEquipmentCalendar',
  description:
    'Set or clear a machine calendar override. Needs core.equipment:update at its plant.',
  target: 'existing',
  permission: 'core.equipment:update',
  fields: z.object({
    calendarId: z
      .uuid()
      .optional()
      .describe('Calendar of this plant. Omit to use the plant default.'),
  }),
});

export const calendarChanged = defineEventContract({
  name: 'core.calendar.availability_changed',
  entity: 'core.calendar',
  version: 1,
  data: z.object({
    plantId: z.uuid(),
    all: z.boolean(),
    equipmentIds: z.array(z.uuid()).optional(),
    fromLocal: z.iso.date().nullable(),
    toLocal: z.null(),
  }),
});
