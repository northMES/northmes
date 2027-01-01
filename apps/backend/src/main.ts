// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type {} from 'temporal-polyfill/types/global';

if (typeof globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition !== 'function') {
  // The polyfill would otherwise reuse an incomplete host implementation.
  if (!Reflect.deleteProperty(globalThis, 'Temporal')) throw new Error('Temporal unavailable');
  await import('temporal-polyfill/global');
}

const { cli } = await import('./cli.ts');
await cli(process.argv.slice(2), { exit: (code) => process.exit(code), log: console });
