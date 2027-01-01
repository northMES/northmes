// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type ArgumentsHost, Catch, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { apiPath } from '@northmes/contracts';
import { DomainError, DomainErrorFilter, type FieldError } from '@northmes/sdk/errors';
import type { Request } from 'express';
import { currentCorrelationId } from '../correlation.ts';

class FirstPartyError extends HttpException {}

/** The web app's own JSON routes. Public REST operations use problem details (ADR 0064). */
export function firstPartyError(
  statusCode: HttpStatus,
  errorCode: string,
  message: string,
  fieldErrors?: readonly FieldError[],
) {
  return new FirstPartyError(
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

const paths = new Set(['/api/account/password', apiPath('web', 'modules')]);
const logger = new Logger('FirstPartyError');

/** Nest can reject the JSON body before a controller or its guards run. */
function webRefusal(error: unknown) {
  if (error instanceof FirstPartyError) return error;
  if (error instanceof DomainError) {
    return firstPartyError(error.getStatus(), error.code, error.message, error.fieldErrors);
  }
  const status =
    error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
  if (status === HttpStatus.UNAUTHORIZED) {
    return firstPartyError(status, 'core.unauthenticated', 'Sign in to use the API');
  }
  if (status === HttpStatus.FORBIDDEN) {
    return firstPartyError(status, 'core.forbidden', 'Access denied.');
  }
  if (status >= HttpStatus.BAD_REQUEST && status < HttpStatus.INTERNAL_SERVER_ERROR) {
    return firstPartyError(status, 'core.invalid_input', 'Send a valid request.');
  }
  logger.error(`First-party request failed with correlation id ${currentCorrelationId()}`);
  return firstPartyError(status, 'core.internal', 'Unexpected error.');
}

@Catch()
export class AppErrorFilter extends DomainErrorFilter {
  override catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() === 'http') {
      const request = host.switchToHttp().getRequest<Request>();
      const path = request.originalUrl.split('?')[0]?.toLowerCase().replace(/\/$/, '');
      if (path && paths.has(path)) return super.catch(webRefusal(exception), host);
    }
    return super.catch(exception, host);
  }
}
