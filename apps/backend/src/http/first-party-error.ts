// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { randomUUIDv7 } from 'node:crypto';
import {
  type ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
} from '@nestjs/common';
import { apiPath } from '@northmes/contracts';
import { DomainError, DomainErrorFilter, type FieldError } from '@northmes/sdk/errors';
import { PROBLEM_CONTENT_TYPE, problemOf } from '@northmes/sdk/rest';
import type { Request, Response } from 'express';
import { currentCorrelationId } from '../correlation.ts';
import { GRAPHQL_PATH } from '../graphql/server.ts';
import { BROWSER_ONLY, type NodeMiddleware, ORIGIN_RULE } from './web-origins.module.ts';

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

const passwordPath = '/api/account/password';
const paths = new Set([passwordPath, apiPath('web', 'modules')]);
const logger = new Logger('FirstPartyError');

/** Nest wraps syntax errors. Other body-parser failures carry their own status. */
function bodyFailure(error: unknown) {
  if (error instanceof FirstPartyError || error instanceof DomainError) return;
  const status =
    error instanceof HttpException
      ? error.getStatus()
      : error instanceof Error && 'status' in error
        ? error.status
        : undefined;
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return { status, code: 'core.request.malformed', message: 'Send a valid request.' };
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return { status, code: 'core.request.too_large', message: 'Send a smaller request.' };
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return {
        status,
        code: 'core.request.unsupported_media_type',
        message: 'Use a supported content type.',
      };
    default:
      return;
  }
}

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
  constructor(
    @Inject(ORIGIN_RULE) private readonly checkOrigin: NodeMiddleware,
    @Inject(BROWSER_ONLY) private readonly browserOnly: NodeMiddleware,
  ) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() === 'http') {
      const http = host.switchToHttp();
      const request = http.getRequest<Request>();
      const path = request.path.toLowerCase().replace(/\/$/, '');
      const failure = bodyFailure(exception);
      if (failure && (paths.has(path) || path === GRAPHQL_PATH || path.startsWith(apiPath()))) {
        const response = http.getResponse<Response>();
        if (response.headersSent) return;
        const send = () => {
          if (paths.has(path)) {
            super.catch(firstPartyError(failure.status, failure.code, failure.message), host);
            return;
          }
          const correlationId = currentCorrelationId() ?? randomUUIDv7();
          response.setHeader('x-northmes-correlation-id', correlationId);
          response.status(failure.status);
          if (path === GRAPHQL_PATH) {
            response.json({
              errors: [
                {
                  message: failure.message,
                  extensions: { code: 'BAD_USER_INPUT', errorCode: failure.code, correlationId },
                },
              ],
            });
          } else {
            response
              .type(PROBLEM_CONTENT_TYPE)
              .json(problemOf({ ...failure, correlationId }, request.path));
          }
        };
        // Nest parses bodies before its origin and browser middleware run (ADR 0011).
        this.checkOrigin(request, response, () => {
          if (path === passwordPath) this.browserOnly(request, response, send);
          else send();
        });
        return;
      }
      if (paths.has(path)) return super.catch(webRefusal(exception), host);
    }
    return super.catch(exception, host);
  }
}
