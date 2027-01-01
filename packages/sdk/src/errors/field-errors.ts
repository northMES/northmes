// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { z } from 'zod';
import type { FieldError } from './domain-error.ts';

/** Keep contract guidance, but never quote unknown keys or repeat a rejected field's text. */
function fieldMessage(issue: z.ZodIssue, input: unknown): string {
  if (issue.code === 'unrecognized_keys') return 'Unexpected field.';
  let value = input;
  for (const key of issue.path) {
    if (typeof value !== 'object' || value === null || !Object.hasOwn(value, key)) break;
    value = (value as Record<PropertyKey, unknown>)[key];
  }
  if (typeof value === 'string' && value.trim() && issue.message.includes(value.trim())) {
    return 'Invalid value.';
  }
  return issue.message;
}

/** Both transports use input-relative paths. Filter schemas parse one argument at a time. */
export function fieldErrorsOf(error: z.ZodError, input: unknown, field?: string): FieldError[] {
  return error.issues.map((issue) => ({
    path: [
      ...(field === undefined ? [] : [field]),
      ...issue.path.map((segment) => (typeof segment === 'symbol' ? String(segment) : segment)),
    ],
    message: fieldMessage(issue, input),
    code: issue.code,
  }));
}
