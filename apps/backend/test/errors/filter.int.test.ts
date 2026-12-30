// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { type INestApplication, Logger } from '@nestjs/common';
import { type GqlEvent, given, gqlClient, useTestDatabase } from '@northmes/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boot } from '../../src/boot/boot.ts';
import { currentCorrelationId } from '../../src/correlation.ts';
import type { InRepoModule } from '../../src/modules.ts';
import { dispatch, ReleaseJob } from '../fixtures/commands/dispatch.ts';
import { dispatcher } from '../fixtures/commands/dispatcher.ts';
import { BROKEN_CHECK_ERROR, brokenRules } from '../fixtures/commands/failing-validators.ts';
import { auditRules, releaseLimits } from '../fixtures/commands/validators.ts';
import { alpha } from '../fixtures/graphql/alpha.ts';
import { faulty, UNKNOWN_ERROR_TEXT } from '../fixtures/graphql/faulty.ts';
import { serverEnvKeys, useServerEnv } from '../fixtures/server-env.ts';

const JOB_ID = '01920000-0000-7000-8000-0000000000a1';
const HEADER = 'x-northmes-correlation-id';
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function release(booted: INestApplication, id = JOB_ID) {
  const response = await fetch(new URL('/graphql', await booted.getUrl()), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-northmes-plant': given.plant(),
      [HEADER]: JOB_ID,
    },
    body: JSON.stringify({
      query: `mutation ($input: DispatchReleaseJobInput!) {
        dispatchReleaseJob(input: $input) { id status }
      }`,
      variables: { input: { id, expectedVersion: 1 } },
    }),
  });
  const correlationId = response.headers.get(HEADER);
  const answer = { status: response.status, ...((await response.json()) as GqlEvent) };
  expect(correlationId).toEqual(expect.stringMatching(UUID_V7));
  expect(correlationId).not.toBe(JOB_ID);
  return { answer, correlationId };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The extensions of a masked error: Yoga's code, core.internal and the request's correlation id. */
const maskedExtensions = {
  code: 'INTERNAL_SERVER_ERROR',
  errorCode: 'core.internal',
  correlationId: expect.stringMatching(UUID),
};

/** The correlation id of an answer's first error. */
function correlationIdOf(answer: {
  errors?: readonly { extensions?: Record<string, unknown> }[];
}): unknown {
  return answer.errors?.[0]?.extensions?.correlationId;
}

describe('the exception filter', () => {
  // The command bus opens a transaction for every command, so the server needs a database.
  const db = useTestDatabase();
  const env = useServerEnv({ database: db });
  let app: INestApplication | undefined;

  // ConfigModule writes the validated environment into process.env, as it does in the server. The
  // stubs remove these keys for each test, and unstubAllEnvs takes them out again afterwards.
  beforeEach(() => {
    for (const key of serverEnvKeys) vi.stubEnv(key, undefined);
  });

  afterEach(async () => {
    await app?.close();
    app = undefined;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  /** Records what the server logs at error level, without writing it. */
  function errorLog() {
    return vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  }

  /** Boots the server with the fixture modules in place of the in-repo ones. */
  async function bootFixtures(...modules: readonly InRepoModule[]): Promise<INestApplication> {
    const log = { info: vi.fn<(line: string) => void>(), error: vi.fn<(line: string) => void>() };
    app = await boot({ env, modules, exit: vi.fn(), log });
    if (!app) throw new Error(`boot exited: ${log.error.mock.calls.join('\n')}`);
    return app;
  }

  // Every path outside the server segments is an SPA path that the shell answers (ADR 0064), so
  // the missing route is under /api/.
  it("E02-S04 a request to a server path that does not exist still gets Nest's 404", async () => {
    const booted = await bootFixtures(alpha);

    const response = await fetch(new URL('/api/v1/no-such-route', await booted.getUrl()), {
      signal: AbortSignal.timeout(2000),
    });

    expect({ status: response.status, body: await response.json() }).toEqual({
      status: 404,
      body: { statusCode: 404, message: 'Not Found' },
    });
  });

  it('E02-S04 overlapping command handlers each see their own HTTP correlation id', async () => {
    const booted = await bootFixtures(dispatch, dispatcher);
    const both = Promise.withResolvers<void>();
    let started = 0;
    let timeout: ReturnType<typeof setTimeout>;
    vi.spyOn(ReleaseJob.command, 'handle').mockImplementation(async ({ id }) => {
      if (++started === 1) {
        timeout = setTimeout(() => both.reject(new Error('Commands did not overlap')), 2000);
      } else {
        clearTimeout(timeout);
        both.resolve();
      }
      await both.promise;
      return { id, status: currentCorrelationId() ?? 'missing' };
    });

    const [first, second] = await Promise.all([release(booted), release(booted, given.plant())]);
    expect(first.correlationId).not.toBe(second.correlationId);
    for (const { answer, correlationId } of [first, second]) {
      expect(answer.data).toMatchObject({ dispatchReleaseJob: { status: correlationId } });
    }
    expect(currentCorrelationId()).toBeUndefined();
  });

  it('E02-S04 a veto reaches the client with code, errorCode core.command_rejected and details.rejectedBy', async () => {
    const booted = await bootFixtures(dispatch, dispatcher, releaseLimits, auditRules);
    const { answer, correlationId } = await release(booted);

    // Both modules veto. release-limits boots first, so its veto is the one the client gets.
    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: 'Quantity 1500 is above the release limit of 1000',
          path: ['dispatchReleaseJob'],
          extensions: {
            code: 'PRECONDITION',
            errorCode: 'core.command_rejected',
            correlationId,
            details: { rejectedBy: 'release-limits' },
          },
        },
      ],
    });
  });

  it('E02-S04 a throwing validator reaches the client as Unexpected error. with a correlation id that the server log names, and without its text', async () => {
    const booted = await bootFixtures(dispatch, dispatcher, brokenRules);
    const logged = errorLog();

    const { answer, correlationId } = await release(booted);
    expect(correlationIdOf(answer)).toBe(correlationId);

    expect(answer).toMatchObject({
      status: 200,
      data: null,
      errors: [
        {
          message: 'Unexpected error.',
          path: ['dispatchReleaseJob'],
          extensions: maskedExtensions,
        },
      ],
    });
    expect(JSON.stringify(answer)).not.toContain(BROKEN_CHECK_ERROR);
    expect(logged).toHaveBeenCalledWith(
      `A GraphQL operation failed with correlation id ${correlationIdOf(answer)}`,
      expect.stringContaining(BROKEN_CHECK_ERROR),
    );
  });

  it.each([
    [400, 'BAD_USER_INPUT'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [412, 'PRECONDITION'],
    [503, 'UNAVAILABLE'],
  ])(
    'a DomainError with status %i reaches the client as %s with its errorCode, message and details',
    async (status, code) => {
      const booted = await bootFixtures(faulty);
      const client = gqlClient(await booted.getUrl());

      const answer = await client.send(
        'query ($status: Int!) { faultyDomainError(status: $status) }',
        {
          status,
        },
      );

      expect(answer).toMatchObject({
        status: 200,
        data: null,
        errors: [
          {
            message: `Refused with status ${status}`,
            path: ['faultyDomainError'],
            extensions: { code, errorCode: 'faulty.refused', details: { status } },
          },
        ],
      });
    },
  );

  it.each([
    ['faultyNotFound', 'Thing t-9 was not found', 'NOT_FOUND'],
    ['faultyForbidden', 'Forbidden', 'FORBIDDEN'],
  ])(
    "Nest's exception thrown in %s reaches the client as %s, %s and no errorCode",
    async (field, message, code) => {
      const booted = await bootFixtures(faulty);
      const client = gqlClient(await booted.getUrl());

      const answer = await client.send(`{ ${field} }`);

      expect(answer).toMatchObject({
        status: 200,
        data: null,
        errors: [{ message, path: [field], extensions: { code } }],
      });
      expect(answer.errors?.[0]?.extensions).not.toHaveProperty('errorCode');
    },
  );

  it("a DomainError's fieldErrors reach the client in extensions.fieldErrors, in the shape of a Zod failure's", async () => {
    const booted = await bootFixtures(faulty);
    const client = gqlClient(await booted.getUrl());

    const answer = await client.send('{ faultyFieldErrors }');

    expect(answer).toMatchObject({
      errors: [
        {
          message: 'The code is already taken.',
          extensions: {
            code: 'CONFLICT',
            errorCode: 'faulty.code_taken',
            fieldErrors: [
              { path: ['code'], message: 'The code is already taken.', code: 'faulty.code_taken' },
            ],
          },
        },
      ],
    });
  });

  it.each([
    ['faultyUnknown', 'a plain Error'],
    ['faultyServerError', 'an HttpException of a status without a GraphQL code'],
  ])(
    '%s, which throws %s, reaches the client masked as Unexpected error. with a correlation id that the server log names, and without its text',
    async (field) => {
      const booted = await bootFixtures(faulty);
      const client = gqlClient(await booted.getUrl());
      const logged = errorLog();

      const answer = await client.send(`{ ${field} }`);

      expect(answer).toMatchObject({
        status: 200,
        data: null,
        errors: [{ message: 'Unexpected error.', path: [field], extensions: maskedExtensions }],
      });
      expect(JSON.stringify(answer)).not.toContain(UNKNOWN_ERROR_TEXT);
      expect(logged).toHaveBeenCalledWith(
        `A GraphQL operation failed with correlation id ${correlationIdOf(answer)}`,
        expect.stringContaining(UNKNOWN_ERROR_TEXT),
      );
    },
  );
});
