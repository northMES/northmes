// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type {} from 'temporal-polyfill/types/global';
import { cli } from './cli.ts';

if (typeof globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition !== 'function') {
  await import('temporal-polyfill/global');
}

await cli(process.argv.slice(2), { exit: (code) => process.exit(code), log: console });
