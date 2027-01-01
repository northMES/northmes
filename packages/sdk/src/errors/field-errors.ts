// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { z } from 'zod';
import type { FieldError } from './domain-error.ts';

/** Only exact, reviewed contract messages may pass through. Refinements can quote any input. */
const fixedGuidance = new Set([
  'An article translates only its name.',
  'Choose a language.',
  'Choose a stock unit.',
  'Choose an active article group of the company.',
  'Choose each machine once.',
  'Choose plants or All plants, not both.',
  'End must follow start.',
  'Enter a name.',
  'Enter a plant-local date and time, YYYY-MM-DDTHH:mm.',
  'Enter a positive count.',
  'Enter an article number.',
  'Enter an email address, such as name@example.com.',
  'Invalid machine id.',
  'The name already has a translation into this language.',
]);

function fieldMessage(issue: z.ZodIssue): string {
  if (fixedGuidance.has(issue.message)) return issue.message;
  switch (issue.code) {
    case 'unrecognized_keys':
      return 'Unexpected field.';
    case 'invalid_format':
      return issue.format === 'uuid' ? 'Invalid UUID' : 'Invalid format.';
    case 'invalid_type':
      return 'Invalid type.';
    case 'too_small':
      if (issue.origin === 'number' && typeof issue.minimum === 'number') {
        return `Too small: expected number to be ${issue.inclusive ? '>=' : '>'}${issue.minimum}`;
      }
      return 'Value is too small.';
    case 'too_big':
      if (issue.origin === 'string' && issue.inclusive && typeof issue.maximum === 'number') {
        const label = issue.path.at(-1) === 'note' ? 'Note' : 'Text';
        return `${label} can be at most ${issue.maximum} characters.`;
      }
      return 'Value is too large.';
    default:
      return 'Invalid value.';
  }
}

/** Both transports use input-relative paths. Filter schemas parse one argument at a time. */
export function fieldErrorsOf(error: z.ZodError, field?: string): FieldError[] {
  return error.issues.map((issue) => ({
    path: [
      ...(field === undefined ? [] : [field]),
      ...issue.path.map((segment) => (typeof segment === 'symbol' ? String(segment) : segment)),
    ],
    message: fieldMessage(issue),
    code: issue.code,
  }));
}
