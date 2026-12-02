// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { configure } from '@testing-library/react';
import { afterEach } from 'vitest';
import { resetAnnouncements } from '../src/ui/lib/announce.ts';

// A findBy query waits 1 s by default. A route's lazy screen chunk can take longer than that to
// transform and render when other test runs load the machine, so the tests wait up to 5 s. A test
// that passes waits only as long as the screen takes.
configure({ asyncUtilTimeout: 5000 });

// A test can end with an announcement still queued, as one that ends right after a save does. The
// queue and its timer go with the test, so the next test starts with an empty queue.
afterEach(() => {
  resetAnnouncements();
});

// happy-dom has no Popover API, which UI SDK opens its popups with (ADR 0094). This adds the part
// a popup's code can see: the open state, the NotSupportedError on an element without the popover
// attribute, and beforetoggle (cancelable when opening) and toggle with oldState and newState.
// Browsers queue toggle as a task; here it fires at once. Light dismiss, the top layer and
// :popover-open are left out, so a test of those runs in a browser. happy-dom shows [popover]
// elements and has getAnimations, so neither needs a stub.
if (!('showPopover' in HTMLElement.prototype)) {
  const open = new WeakSet<HTMLElement>();

  function toggleEvent(type: string, opening: boolean): Event {
    return Object.assign(new Event(type, { cancelable: type === 'beforetoggle' && opening }), {
      oldState: opening ? 'closed' : 'open',
      newState: opening ? 'open' : 'closed',
    });
  }

  function setOpen(element: HTMLElement, opening: boolean): void {
    if (!element.hasAttribute('popover')) {
      throw new DOMException('The element has no popover attribute.', 'NotSupportedError');
    }
    if (open.has(element) === opening) {
      return;
    }
    if (!element.dispatchEvent(toggleEvent('beforetoggle', opening))) {
      return;
    }
    if (opening) {
      open.add(element);
    } else {
      open.delete(element);
    }
    element.dispatchEvent(toggleEvent('toggle', opening));
  }

  Object.assign(HTMLElement.prototype, {
    showPopover(this: HTMLElement) {
      setOpen(this, true);
    },
    hidePopover(this: HTMLElement) {
      setOpen(this, false);
    },
    togglePopover(this: HTMLElement, force?: boolean | { force?: boolean }) {
      const wanted = typeof force === 'object' ? force.force : force;
      setOpen(this, wanted ?? !open.has(this));
      return open.has(this);
    },
  });
}
