// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { Body, Controller, Headers, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { z } from 'zod';
import { firstPartyError } from '../../../../http/first-party-error.ts';
import { Public } from '../../../../principal.ts';
import { AuthService, type NewPasswordRefusal } from '../../core/access/auth.service.ts';

/** The route of the new password step, outside Better Auth's /api/auth. */
export const NEW_PASSWORD_PATH = '/api/account/password';

/** The bearer token of an Authorization header. */
const bearer = /^Bearer\s+(\S+)$/i;

/** The body of the route: the temporary password the user signed in with, and the new one. */
const newPasswordBody = z.object({
  currentPassword: z.string(),
  newPassword: z.string(),
});

/** The status and message of each refusal, which the web words by its code. */
const refusals: Readonly<Record<NewPasswordRefusal, { status: HttpStatus; message: string }>> = {
  'core.current_password_wrong': {
    status: HttpStatus.BAD_REQUEST,
    message: 'The temporary password is wrong. Sign in again.',
  },
  'core.password_too_short': {
    status: HttpStatus.BAD_REQUEST,
    message: 'Use at least 8 characters.',
  },
  'core.password_too_long': {
    status: HttpStatus.BAD_REQUEST,
    message: 'Use at most 128 characters.',
  },
  'core.password_unchanged': {
    status: HttpStatus.BAD_REQUEST,
    message: 'Choose a password other than the temporary one.',
  },
  'core.password_change_not_required': {
    status: HttpStatus.CONFLICT,
    message: 'Your password is not temporary. Nothing changed.',
  },
};

/**
 * The new password step (ADR 0051 rule 13, D2 SI16 to SI18, issue #416): a user who signed in with
 * a temporary password sets their own here, with the temporary one as currentPassword, and every
 * other request is refused with core.password_change_required until they have. The principal
 * refuses such a user, so the route is Public and checks the JWT itself: without a valid one it
 * answers 401. A refusal includes its code, message, correlation id and any field errors.
 * A saved password answers 200 with { ok: true }.
 */
@Public()
@Controller()
export class NewPasswordController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post(NEW_PASSWORD_PATH)
  @HttpCode(HttpStatus.OK)
  async setNewPassword(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<{ ok: true }> {
    const token = bearer.exec(authorization ?? '')?.[1];
    const caller = token ? await this.auth.sessionOfToken(token) : null;
    if (!caller) {
      throw firstPartyError(
        HttpStatus.UNAUTHORIZED,
        'core.unauthenticated',
        'Sign in to use the API',
      );
    }
    const parsed = newPasswordBody.safeParse(body);
    if (!parsed.success) {
      throw firstPartyError(
        HttpStatus.BAD_REQUEST,
        'core.invalid_input',
        'Send currentPassword and newPassword.',
        parsed.error.issues.map(({ path, code }) => ({
          path: path.map(String),
          code,
          message: 'Enter a password.',
        })),
      );
    }
    const { currentPassword, newPassword } = parsed.data;
    const refusal = await this.auth.setNewPassword(caller, currentPassword, newPassword);
    if (refusal === undefined) return { ok: true };
    const { status, message } = refusals[refusal];
    const field = refusal === 'core.current_password_wrong' ? 'currentPassword' : 'newPassword';
    throw firstPartyError(
      status,
      refusal,
      message,
      refusal === 'core.password_change_not_required'
        ? undefined
        : [{ path: [field], code: refusal, message }],
    );
  }
}
