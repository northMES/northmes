// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type { z } from 'zod';
import type { FieldError } from './domain-error.ts';

/**
 * A refinement can quote a different field from the one it marks. Bound the work on a rejected
 * request, falling back to fixed messages for large or cyclic inputs.
 */
function submittedText(input: unknown): string[] | undefined {
  const pending = [input];
  const text = new Set<string>();
  for (let index = 0; index < pending.length; index++) {
    const value = pending[index];
    // Short labels such as "name" often appear in another field's guidance.
    if (typeof value === 'string' && value.trim().length >= 6) text.add(value.trim());
    if (typeof value !== 'object' || value === null) continue;
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      if (pending.length >= 512) return undefined;
      const child = (value as Record<string, unknown>)[key];
      if (
        typeof child === 'string' &&
        /password|secret|token|apiKey|pin/i.test(key) &&
        child.trim()
      ) {
        text.add(child.trim());
      }
      pending.push(child);
    }
  }
  return [...text];
}

function fieldMessage(issue: z.ZodIssue, input: unknown, text: string[] | undefined): string {
  if (issue.code === 'unrecognized_keys') return 'Unexpected field.';
  if (!text || text.some((value) => issue.message.includes(value))) return 'Invalid value.';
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
  const text = submittedText(input);
  return error.issues.map((issue) => ({
    path: [
      ...(field === undefined ? [] : [field]),
      ...issue.path.map((segment) => (typeof segment === 'symbol' ? String(segment) : segment)),
    ],
    message: fieldMessage(issue, input, text),
    code: issue.code,
  }));
}
