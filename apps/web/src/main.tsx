// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type {} from 'temporal-polyfill/types/global';
import { announce } from './ui/lib/announce.ts';

// Load the app only after the plant clock is available to shared modules (ADR 0024).
let stage = 'Temporal';
async function start() {
  if (typeof globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition !== 'function') {
    // The polyfill caches any existing implementation on first import, even an incomplete one.
    if (!Reflect.deleteProperty(globalThis, 'Temporal')) throw new Error('Temporal unavailable');
    await import('temporal-polyfill/global');
  }
  stage = 'app';
  await import('./app.tsx');
}

void start().catch((error: unknown) => {
  const id =
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
  // Import errors can include URLs or application data. Keep the diagnostic fields bounded.
  const kind =
    error instanceof TypeError
      ? 'TypeError'
      : error instanceof SyntaxError
        ? 'SyntaxError'
        : 'Error';
  console.error('web.start_failed', stage, kind, id);
  const advice =
    'Reload the page. If the problem continues, give your plant admin the correlation id.';
  document.title = 'Could not start · NorthMES';
  document.getElementById('main')?.removeAttribute('aria-busy');
  const heading = document.querySelector('#root h1');
  const message = document.querySelector('#root main p');
  if (heading) heading.textContent = 'Could not start NorthMES';
  if (message) message.textContent = `${advice} Code: web.start_failed. Correlation id: ${id}`;
  announce(`Could not start NorthMES. ${advice}`, 'assertive');
});
