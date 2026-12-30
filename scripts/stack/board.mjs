// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The URL that pnpm dev and pnpm demo print: the seeded plant's planning board (ADR 0062).

import { seedCompany, seedPlants } from './seed.mjs';

/**
 * The URL of the first seed plant's planning board at origin, built with planningLinks.board. Under plain
 * node, @northmes/planning-contracts resolves to its dist/, so the import waits for the call: the
 * stack's pnpm northmes builds the server and the packages it imports, this one among them, before
 * pnpm dev and pnpm demo ask for the URL.
 * @param {string} origin
 * @returns {Promise<string>}
 */
export async function boardUrl(origin) {
  const { planningLinks } = await import('@northmes/planning-contracts');
  const plant = `${seedCompany.slug}/${seedPlants[0].slug}`;
  return new URL(planningLinks.board({ plant }).href, origin).href;
}
