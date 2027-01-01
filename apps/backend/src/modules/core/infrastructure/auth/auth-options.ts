// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

import { apiKey } from '@better-auth/api-key';
import { HttpStatus } from '@nestjs/common';
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth';
import { admin, bearer, jwt, organization, username } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import {
  adminAc,
  defaultStatements,
  memberAc,
  ownerAc,
} from 'better-auth/plugins/organization/access';
import type { Dialect } from 'kysely';
import { signInLockout } from './sign-in-lockout.ts';

export { SIGN_IN_LOCKOUT_FAILURES, SIGN_IN_LOCKOUT_SECONDS } from './sign-in-lockout.ts';

/** The schema that holds Better Auth's tables, which core's migrations create (ADR 0010). */
export const AUTH_SCHEMA = 'auth';

/** Where Better Auth's handler answers on the Nest app. */
export const AUTH_BASE_PATH = '/api/auth';

/**
 * The header that carries the client's address to Better Auth. AuthService sets it on every request
 * to /api/auth/* from req.ip, which follows NORTHMES_TRUSTED_PROXY_HOPS, and replaces any value the
 * client sent (#476). Better Auth reads no socket, only headers.
 */
export const CLIENT_ADDRESS_HEADER = 'x-northmes-client-address';

/** How long a JWT for the web lives. The web gets a new one from /api/auth/token. */
export const JWT_LIFETIME = '5m';

/**
 * How long Better Auth signs with one JWT key, in seconds: after 30 days the next JWT gets a new
 * key, and the old key still verifies the JWTs it signed (audit B12). Better Auth's own rotation
 * replaces a keyring of NorthMES's own (ADR 0047), since the keys live in auth.jwks encrypted with
 * the auth secret.
 */
export const JWT_KEY_ROTATION_SECONDS = 30 * 24 * 60 * 60;

/**
 * How long a session lives after sign-in or its last renewal, in seconds. The session token from
 * set-auth-token is the web's refresh token: it only mints the five-minute JWTs from
 * /api/auth/token, until the session expires or is revoked. The maintainer chose 12 hours, about a
 * shift, so an idle session ends while one in use stays open.
 */
export const SESSION_LIFETIME_SECONDS = 12 * 60 * 60;

/** How old a session gets before a request renews its expiry, in seconds: an hour of use. */
export const SESSION_RENEWAL_SECONDS = 60 * 60;

/**
 * How long a session lives at most from sign-in, in seconds, however much it is used (security
 * audit 2026-10-11, B6). A renewal never moves its expiry past this, so a user signs in at least
 * once a day, also in a tab that stays open.
 */
export const SESSION_ABSOLUTE_LIFETIME_SECONDS = 24 * 60 * 60;

/** When a session that signed in at createdAt ends, however much it is used. */
function absoluteEnd(createdAt: Date): Date {
  return new Date(createdAt.getTime() + SESSION_ABSOLUTE_LIFETIME_SECONDS * 1000);
}

/**
 * The expiry that a renewal at `now` gives a session that signed in at createdAt: the renewal's
 * own expiresAt, capped at the session's absolute end, or null once that end has passed.
 */
export function renewedExpiry(createdAt: Date, expiresAt: Date, now: Date): Date | null {
  const end = absoluteEnd(createdAt);
  if (end <= now) return null;
  return expiresAt < end ? expiresAt : end;
}

/** Whether a session is live at `now`: it has not expired nor reached its absolute end. */
export function sessionIsLive(
  { createdAt, expiresAt }: { readonly createdAt: Date; readonly expiresAt: Date },
  now: Date,
): boolean {
  return expiresAt > now && absoluteEnd(createdAt) > now;
}

/** The api-key configuration of integration tokens (ADR 0073). */
export const INTEGRATION_KEY_CONFIG = 'integration';

/** The prefix of every integration token's secret, which the credential guard reads (ADR 0073). */
export const INTEGRATION_KEY_PREFIX = 'nms_int_';

/** How many letters an integration token's secret has after its prefix: Better Auth's default. */
export const INTEGRATION_KEY_LENGTH = 64;

/** The longest an integration token lives, in days (ADR 0073). */
export const INTEGRATION_KEY_MAX_DAYS = 365;

/**
 * The api-key plugin's settings for integration tokens (ADR 0073): keys that belong to the
 * company's Better Auth organization, with the nms_int_ prefix, stored only as a hash, without the
 * first characters of the secret, and expiring within INTEGRATION_KEY_MAX_DAYS. The plugin's own
 * rate limit is off, since NorthMES counts calls per credential in its own throttler (ADR 0073
 * section 6), and no key ever stands in for a session (ADR 0011).
 */
export const integrationKeyOptions = {
  configId: INTEGRATION_KEY_CONFIG,
  references: 'organization',
  defaultPrefix: INTEGRATION_KEY_PREFIX,
  defaultKeyLength: INTEGRATION_KEY_LENGTH,
  maximumNameLength: 80,
  requireName: true,
  disableKeyHashing: false,
  startingCharactersConfig: { shouldStore: false },
  keyExpiration: { minExpiresIn: 1, maxExpiresIn: INTEGRATION_KEY_MAX_DAYS },
  rateLimit: { enabled: false },
  enableSessionForAPIKeys: false,
} as const;

/**
 * The organization plugin's access control: its default roles, with the apiKey statement added so
 * that core's createIntegrationToken may create a key of the company's organization on the server.
 * NorthMES has already checked core.integration:manage with can() by then (ADR 0010); Better Auth
 * checks only that the creator is a member of the organization. The organization and api-key
 * plugins answer no HTTP path (openPaths), so these roles reach no client.
 */
const organizationAccess = createAccessControl({ ...defaultStatements, apiKey: ['create'] });

const organizationRoles = {
  owner: organizationAccess.newRole({ ...ownerAc.statements, apiKey: ['create'] }),
  admin: organizationAccess.newRole({ ...adminAc.statements, apiKey: ['create'] }),
  member: organizationAccess.newRole({ ...memberAc.statements, apiKey: ['create'] }),
};

/**
 * The paths of the admin and api-key plugins. NorthMES calls them only on the server, through
 * auth.api from its own commands, so their HTTP paths are disabled (ADR 0011). Sign-up, the
 * username check and /update-user are disabled too, and so is the username plugin's sign-in: a user
 * signs in on the web with email and password only, as the maintainer decided. A person without
 * email signs in with a badge at the operator station (ADR 0010).
 */
export const disabledPaths: readonly string[] = [
  '/admin/set-role',
  '/admin/get-user',
  '/admin/create-user',
  '/admin/update-user',
  '/admin/list-users',
  '/admin/list-user-sessions',
  '/admin/unban-user',
  '/admin/ban-user',
  '/admin/impersonate-user',
  '/admin/stop-impersonating',
  '/admin/revoke-user-session',
  '/admin/revoke-user-sessions',
  '/admin/remove-user',
  '/admin/set-user-password',
  '/admin/has-permission',
  '/api-key/create',
  '/api-key/get',
  '/api-key/update',
  '/api-key/delete',
  '/api-key/list',
  '/is-username-available',
  '/sign-in/username',
  '/sign-up/email',
  // Better Auth applies the bearer plugin's session only after every before hook has run, so the
  // username plugin's immutableUsername check finds no session on a bearer request and lets a
  // rename through. A user's own profile changes go through core's commands instead.
  '/update-user',
];

/**
 * The Better Auth routes that answer over HTTP: the ones the web calls, which are sign-in, the JWT
 * and sign-out. Every other route answers 404, the organization plugin's among them, which would
 * show a member every colleague's email and let them leave the company (ADR 0011). NorthMES calls
 * those plugins only on the server, through auth.api.
 */
export const openPaths: readonly string[] = ['/sign-in/email', '/sign-out', '/token'];

/**
 * Answers 404 for a request to any route outside openPaths, before the route runs. disabledPaths
 * alone is not enough: it matches exact paths, so it cannot close a route with a parameter such as
 * /callback/:id, and a route that a Better Auth upgrade adds would answer until someone listed it.
 */
function onlyOpenPaths(): BetterAuthPlugin {
  return {
    id: 'northmes-open-paths',
    onRequest: async (request) => {
      const { pathname } = new URL(request.url);
      if (openPaths.some((path) => pathname === `${AUTH_BASE_PATH}${path}`)) return;
      return { response: new Response('Not Found', { status: HttpStatus.NOT_FOUND }) };
    },
  };
}

export interface AuthOptionsInput {
  /** The database Better Auth reads and writes, through its own pool as nm_auth. */
  readonly dialect: Dialect;
  /** NORTHMES_PUBLIC_ORIGIN, the origin of the API, which also issues and audits the JWTs. */
  readonly baseURL: string;
  /** The secret that signs cookies and encrypts the JWT keys. */
  readonly secret: string;
  /** The origins of the web app, from webOrigins in northmes.config.json. */
  readonly webOrigins: readonly string[];
}

/**
 * Better Auth's options in NorthMES (ADR 0010): the username plugin for the never-reassigned
 * handle (its sign-in path is disabled), the organization, admin and api-key plugins, and the bearer and jwt plugins that give the web a short-lived JWT, since the web and
 * the API may be on different origins. The session token that mints the JWTs lives
 * SESSION_LIFETIME_SECONDS after its last renewal and SESSION_ABSOLUTE_LIFETIME_SECONDS at most. Only openPaths answer over HTTP. Sign-up is disabled, ids are uuids and the tables are in the
 * auth schema. Sign-in is throttled per client address and an account locks after repeated
 * failures (#476). The same options build the runtime instance and core's migration, and the drift
 * test compares the two.
 */
export function authOptions({ dialect, baseURL, secret, webOrigins }: AuthOptionsInput) {
  return {
    appName: 'NorthMES',
    baseURL,
    basePath: AUTH_BASE_PATH,
    secret,
    database: { dialect, type: 'postgres', schemaName: AUTH_SCHEMA },
    trustedOrigins: [baseURL, ...webOrigins],
    disabledPaths: [...disabledPaths],
    emailAndPassword: { enabled: true, disableSignUp: true },
    session: { expiresIn: SESSION_LIFETIME_SECONDS, updateAge: SESSION_RENEWAL_SECONDS },
    databaseHooks: {
      session: {
        update: {
          // Better Auth renews a session in getSession, which has just read it into the context,
          // so the renewal is capped at the session's absolute end, and refused after it: the
          // request answers 401 and mints no JWT.
          before: async (data, context) => {
            const createdAt = context?.context.session?.session.createdAt;
            if (!(data.expiresAt instanceof Date) || !createdAt) return;
            const expiresAt = renewedExpiry(new Date(createdAt), data.expiresAt, new Date());
            return expiresAt ? { data: { ...data, expiresAt } } : false;
          },
        },
      },
    },
    user: {
      additionalFields: {
        // Set with a temporary password that an admin hands out, cleared when the user sets their
        // own on the new password step (ADR 0051 rule 13). No client may set it.
        mustChangePassword: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    // On whatever NODE_ENV is: Better Auth's default throttles only in production, and NorthMES
    // treats an unset NODE_ENV as production (#476). Its rules apply per client address: 3
    // sign-ins in 10 seconds, and 100 requests in 10 seconds on the other paths.
    rateLimit: { enabled: true, storage: 'database' },
    telemetry: { enabled: false },
    advanced: {
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
      database: { generateId: 'uuid' },
      defaultCookieAttributes: { sameSite: 'strict' },
    },
    plugins: [
      // A username is never reassigned (ADR 0010, ADR 0051). The flag guards a call that carries
      // the session cookie; /update-user is disabled over HTTP because a bearer request passes it.
      username({ immutableUsername: true }),
      organization({
        allowUserToCreateOrganization: false,
        ac: organizationAccess,
        roles: organizationRoles,
      }),
      admin(),
      apiKey([integrationKeyOptions]),
      bearer(),
      onlyOpenPaths(),
      signInLockout(),
      jwt({
        jwks: { rotationInterval: JWT_KEY_ROTATION_SECONDS },
        jwt: {
          expirationTime: JWT_LIFETIME,
          // The subject is the user's id; the JWT carries nothing else about the user.
          definePayload: ({ session }) => ({ sid: session.id }),
        },
      }),
    ],
  } satisfies BetterAuthOptions;
}
