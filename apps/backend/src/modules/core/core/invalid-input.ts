// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { DomainError } from '@northmes/sdk/errors';

export function invalidInput(
  code: `core.${string}`,
  message: string,
  ...fields: (string | false)[]
) {
  const fieldErrors = fields.flatMap((field) => (field ? [{ path: [field], code, message }] : []));
  return new DomainError({
    code,
    message,
    status: HttpStatus.BAD_REQUEST,
    ...(fieldErrors.length > 0 && { fieldErrors }),
  });
}
