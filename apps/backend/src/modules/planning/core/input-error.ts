// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { HttpStatus } from '@nestjs/common';
import { DomainError } from '@northmes/sdk/errors';

export function invalidInput(code: `planning.${string}`, message: string, field?: string) {
  return new DomainError({
    code,
    status: HttpStatus.BAD_REQUEST,
    message,
    ...(field && { fieldErrors: [{ path: [field], code, message }] }),
  });
}

export function plantRequired() {
  return invalidInput('planning.plant_required', 'Choose a plant.');
}
