// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Secrets, type ServerEnv, secretsConfig } from '@northmes/sdk/config';
import { betterAuth } from 'better-auth';
import { Kysely, PostgresDialect, sql } from 'kysely';
import type { Pool } from 'pg';
import { rolePool } from '../../../../db/pool.ts';
import { WEB_ORIGINS } from '../../../../http/web-origins.module.ts';
import { type AuthOptionsInput, authOptions } from './auth-options.ts';

/** The login of Better Auth's own pool (ADR 0010): rights on the auth schema only. */
const authRole = 'nm_auth';

/** A Better Auth instance with NorthMES's options. */
export function createAuth(input: AuthOptionsInput) {
  return betterAuth(authOptions(input));
}

/** The Better Auth instance of the server, with the API of every plugin it runs. */
export type Auth = ReturnType<typeof createAuth>;

/**
 * Better Auth for the server, on a pool of its own that logs in as nm_auth (ADR 0010). The pool
 * and the instance are created when first used, so pnpm northmes migrate, whose secrets hold
 * neither nm_auth's password nor Better Auth's secret, builds the app without them. The pool ends
 * when the app shuts down.
 */
@Injectable()
export class BetterAuth implements OnApplicationShutdown {
  #pool?: Pool;
  #db?: Kysely<unknown>;
  #auth?: Auth;

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService<ServerEnv, true>,
    @Inject(secretsConfig.KEY) private readonly secrets: Secrets,
    @Inject(WEB_ORIGINS) private readonly webOrigins: readonly string[],
  ) {}

  /** The instance, created on first use. */
  get auth(): Auth {
    if (!this.#auth) {
      const pool = rolePool(
        this.config.get('DATABASE_URL', { infer: true }),
        authRole,
        this.secrets.NORTHMES_DB_AUTH_PASSWORD ?? '',
      );
      this.#pool = pool;
      this.#db = new Kysely({ dialect: new PostgresDialect({ pool }) });
      this.#auth = createAuth({
        dialect: new PostgresDialect({ pool }),
        baseURL: this.config.get('NORTHMES_PUBLIC_ORIGIN', { infer: true }),
        secret: this.secrets.NORTHMES_AUTH_SECRET ?? '',
        webOrigins: this.webOrigins,
      });
    }
    return this.#auth;
  }

  /** Lock the user first, even when two resets both need to create the credential account. */
  async setPassword(userId: string, hash: string, temporary: boolean): Promise<void> {
    if (!this.#db) throw new Error('Better Auth has not initialized its pool');
    await this.#db.transaction().execute(async (tx) => {
      // biome-ignore lint/plugin/no-writes-outside-commands: nm_auth locks the user for the credential reset (ADR 0010).
      await sql`update auth."user" set "mustChangePassword" = ${temporary}, "updatedAt" = now()
                 where id = ${userId}`.execute(tx);
      // biome-ignore lint/plugin/no-writes-outside-commands: Better Auth owns the credential in this nm_auth reset transaction.
      const { rows } = await sql`
        update auth.account set password = ${hash}, "updatedAt" = now()
         where "userId" = ${userId} and "providerId" = 'credential'
         returning id`.execute(tx);
      if (rows.length === 0) {
        // biome-ignore lint/plugin/no-writes-outside-commands: nm_auth creates the missing credential under the same user lock.
        await sql`
          insert into auth.account ("userId", "accountId", "providerId", password, "updatedAt")
          values (${userId}, ${userId}, 'credential', ${hash}, now())`.execute(tx);
      }
      if (temporary) {
        // biome-ignore lint/plugin/no-writes-outside-commands: nm_auth revokes sessions atomically with the temporary password reset.
        await sql`delete from auth.session where "userId" = ${userId}`.execute(tx);
      }
    });
  }

  /** Lock in the same order as a reset, then replace only the credential the caller verified. */
  async replaceTemporaryPassword(
    userId: string,
    sessionId: string,
    verifiedHash: string,
    newHash: string,
  ): Promise<boolean> {
    if (!this.#db) throw new Error('Better Auth has not initialized its pool');
    return this.#db.transaction().execute(async (tx) => {
      const user = await sql`
        select id from auth."user" where id = ${userId} and "mustChangePassword"
         for update`.execute(tx);
      if (user.rows.length === 0) return false;
      // biome-ignore lint/plugin/no-writes-outside-commands: nm_auth replaces only the verified credential for the active session.
      const { rows } = await sql`
        update auth.account set password = ${newHash}, "updatedAt" = now()
         where "userId" = ${userId} and "providerId" = 'credential'
           and password = ${verifiedHash}
           and exists (select 1 from auth.session where id = ${sessionId} and "userId" = ${userId})
         returning id`.execute(tx);
      if (rows.length === 0) return false;
      // biome-ignore lint/plugin/no-writes-outside-commands: nm_auth clears the reset flag in the credential replacement transaction.
      await sql`update auth."user" set "mustChangePassword" = false, "updatedAt" = now()
                 where id = ${userId}`.execute(tx);
      // biome-ignore lint/plugin/no-writes-outside-commands: nm_auth revokes other sessions in the credential replacement transaction.
      await sql`delete from auth.session where "userId" = ${userId} and id <> ${sessionId}`.execute(
        tx,
      );
      return true;
    });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.#pool?.end();
  }
}
