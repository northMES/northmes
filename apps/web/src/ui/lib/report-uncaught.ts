// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/**
 * Hands an error to the window's error event, as an uncaught error. Every browser NorthMES supports
 * has reportError; a runtime without it, such as the test DOM, gets the error event itself. UI SDK
 * catches what the handlers it runs throw and keeps it in the part's state, so a part that runs a
 * caller's handler reports the error with this, as it was reported before UI SDK (ADR 0094).
 */
export function reportUncaught(error: unknown) {
  if (typeof globalThis.reportError === 'function') {
    globalThis.reportError(error);
    return;
  }
  let message: string;
  try {
    message = error instanceof Error ? error.message : String(error);
  } catch {
    message = 'Uncaught error';
  }
  window.dispatchEvent(new ErrorEvent('error', { error, message }));
}
