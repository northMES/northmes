// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/**
 * Stops the click that follows a press a popup consumed. UI SDK's `modal="pointer"` prevents the
 * outside pointerdown that closes a menu or a select, but a browser still fires the click after it,
 * so a button, a link or a Base UI dialog's backdrop under the press would act on it. Base UI's
 * modal popups kept the whole press from the page (ADR 0094). The next pointerdown ends the wait, so
 * a press that never clicks leaves no listener for a later one.
 */
export function consumeNextClick() {
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
    end();
  };
  const end = () => {
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', end, true);
  };
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', end, true);
}
