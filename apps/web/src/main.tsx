// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type {} from 'temporal-polyfill/types/global';

// Load the app only after the plant clock is available to shared modules (ADR 0024).
async function start() {
  if (typeof globalThis.Temporal?.ZonedDateTime?.prototype?.getTimeZoneTransition !== 'function') {
    if (globalThis.Temporal) {
      // The global entry skips installation whenever Temporal exists, even if incomplete.
      const { installImplementation } = await import('temporal-polyfill/shim');
      installImplementation();
    } else {
      await import('temporal-polyfill/global');
    }
  }
  await import('./app.tsx');
}

void start().catch(() => {
  document.title = 'Could not start · NorthMES';
  document.getElementById('main')?.removeAttribute('aria-busy');
  const heading = document.querySelector('#root h1');
  const message = document.querySelector('#root main p');
  if (heading) heading.textContent = 'Could not start NorthMES';
  if (message) message.textContent = 'Check your connection and reload this page.';
  const alert = document.getElementById('announcer-assertive');
  if (alert)
    alert.textContent = 'Could not start NorthMES. Check your connection and reload this page.';
});
