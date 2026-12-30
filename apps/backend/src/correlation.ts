// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { AsyncLocalStorage } from 'node:async_hooks';

const requests = new AsyncLocalStorage<{ id: string | undefined }>();

/** Keeps the server-issued id across the command transaction and error handling (ADR 0046). */
export function withCorrelationId<T>(id: string, run: () => T): T {
  return requests.run({ id }, run);
}

/** Undefined outside a correlated request. */
export function currentCorrelationId(): string | undefined {
  return requests.getStore()?.id;
}

/** A subscription outlives the initiating operation. Each failed event gets its own id. */
export function endRequestCorrelation(): void {
  const request = requests.getStore();
  if (request) request.id = undefined;
}
