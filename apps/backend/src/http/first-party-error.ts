// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpException, HttpStatus } from '@nestjs/common';
import type { FieldError } from '@northmes/sdk/errors';
import { currentCorrelationId } from '../correlation.ts';

/** The web app's own JSON routes. Public REST operations use problem details (ADR 0064). */
export function firstPartyError(
  statusCode: HttpStatus,
  errorCode: string,
  message: string,
  fieldErrors?: readonly FieldError[],
) {
  return new HttpException(
    {
      statusCode,
      ...(statusCode === HttpStatus.BAD_REQUEST ? { error: 'Bad Request' } : {}),
      errorCode,
      message,
      correlationId: currentCorrelationId(),
      fieldErrors,
    },
    statusCode,
  );
}
