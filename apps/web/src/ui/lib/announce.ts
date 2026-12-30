// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic

/** The id of the polite live region that index.html holds outside #root. */
export const politeRegionId = 'announcer-polite';

/** The pause between clearing the region and setting a message, and before the next message. */
const step = 150;

type Priority = 'polite' | 'assertive';

/**
 * Create the live region at the end of body when the page has none, as in tests.
 */
function liveRegion(priority: Priority): HTMLElement {
  const id = `announcer-${priority}`;
  const existing = document.getElementById(id);
  if (existing !== null) return existing;
  const region = document.createElement('div');
  region.id = id;
  region.className = 'sr-only';
  region.setAttribute('role', priority === 'polite' ? 'status' : 'alert');
  region.setAttribute('aria-live', priority);
  region.setAttribute('aria-atomic', 'true');
  document.body.append(region);
  return region;
}

/**
 * Whether the page is gone, as when a test's window closes while a message is still queued. The
 * queue then empties and stops, so the next message on a page starts it again.
 */
function pageGone(): boolean {
  if (typeof document !== 'undefined') return false;
  resetAnnouncements();
  return true;
}

function channel(priority: Priority) {
  const queue: string[] = [];
  let pending: ReturnType<typeof setTimeout> | undefined;
  function speakNext(): void {
    if (pageGone()) return;
    const message = queue[0];
    if (message === undefined) {
      pending = undefined;
      return;
    }
    liveRegion(priority).textContent = '';
    pending = setTimeout(() => {
      if (pageGone()) return;
      queue.shift();
      liveRegion(priority).textContent = message;
      pending = setTimeout(speakNext, step);
    }, step);
  }
  return {
    send(message: string) {
      queue.push(message);
      if (pending === undefined) speakNext();
    },
    reset() {
      clearTimeout(pending);
      pending = undefined;
      return queue.splice(0);
    },
  };
}
const channels = { polite: channel('polite'), assertive: channel('assertive') };

/**
 * Use the assertive region for urgent interruptions such as a lost reservation. Messages go
 * through a queue that clears the region and then sets the text, so a repeated message is read
 * again and two calls in one tick arrive in order. Toasts never carry the only copy of a message.
 */
export function announce(message: string, priority: Priority = 'polite'): void {
  channels[priority].send(message);
}

function clearAlerts(): string[] {
  const unsaid = channels.assertive.reset();
  const region = typeof document !== 'undefined' && document.getElementById('announcer-assertive');
  if (region) region.textContent = '';
  return unsaid;
}

let paused = new WeakMap<object, string[]>();

/** Carry unspoken alerts between views of the same session only. */
export function attachAlerts(session: object | undefined) {
  const messages = session && paused.get(session);
  paused = new WeakMap();
  for (const message of messages ?? []) announce(message, 'assertive');
  return () => {
    const unsaid = clearAlerts();
    if (session && unsaid.length) paused.set(session, unsaid);
  };
}

/**
 * Drops the queued messages and the timer of the step in progress, so the next message starts the
 * queue again. The web test setup calls it after each test, so a message one test leaves queued
 * neither speaks into the next test nor fires after the test file has ended.
 */
export function resetAnnouncements(): void {
  paused = new WeakMap();
  channels.polite.reset();
  clearAlerts();
}
