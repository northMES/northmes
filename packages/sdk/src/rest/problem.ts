// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import type { FieldError } from '../errors/domain-error.ts';
import type { OperationError } from '../operations/runner.ts';

/** The media type of a problem response (RFC 9457). */
export const PROBLEM_CONTENT_TYPE = 'application/problem+json';

/**
 * The base of a problem's `type` URI, which the error code completes (docs/plan/05, REST errors).
 * M-36 is open: this is the working default, and every problem builds its type from this constant
 * alone, so the maintainer's answer changes one line.
 */
export const PROBLEM_TYPE_BASE = 'https://docs.northmes.dev/errors/';

/** A REST error as the public API answers it, application/problem+json (RFC 9457, ADR 0064). */
export interface Problem {
  /** PROBLEM_TYPE_BASE followed by the code. */
  readonly type: string;
  /** The fixed title of the status, the same for every error of that status. */
  readonly title: string;
  readonly status: number;
  /** The error's message, which names no internals; a masked error says Unexpected error. */
  readonly detail: string;
  /** The request's path. */
  readonly instance: string;
  /** The module-scoped code, such as core.version_conflict, or core.internal for a masked error. */
  readonly code: string;
  /** The field errors of the input, in the shape GraphQL's fieldErrors use; empty for none. */
  readonly errors: readonly FieldError[];
  /** The values a client reads by code, such as details.permission of core.forbidden. */
  readonly details?: Readonly<Record<string, unknown>>;
  readonly correlationId: string;
}

/** The title of each status the error model knows (docs/plan/05, error model). */
const titles: Readonly<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'Invalid input',
  [HttpStatus.UNAUTHORIZED]: 'Not signed in',
  [HttpStatus.FORBIDDEN]: 'Not permitted',
  [HttpStatus.NOT_FOUND]: 'Not found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.PRECONDITION_FAILED]: 'Precondition failed',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'Request too large',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'Unsupported media type',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too many requests',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Unavailable',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Unexpected error',
};

/** The `type` URI of a problem with this code. */
export function problemType(code: string): string {
  return `${PROBLEM_TYPE_BASE}${code}`;
}

/** The problem response of an operation error, for a request to `instance`. */
export function problemOf(error: OperationError, instance: string): Problem {
  const { status, code, message, details, fieldErrors = [], correlationId } = error;
  return {
    type: problemType(code),
    title: titles[status] ?? titles[HttpStatus.INTERNAL_SERVER_ERROR] ?? 'Unexpected error',
    status,
    detail: message,
    instance,
    code,
    errors: fieldErrors,
    ...(details ? { details } : {}),
    correlationId,
  };
}
