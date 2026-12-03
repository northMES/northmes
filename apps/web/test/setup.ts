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

// happy-dom has no Popover API, which UI SDK opens its popups with (ADR 0094). This adds what a
// popup's code reads, after the HTML spec: the open state, which UI SDK checks with
// matches(':popover-open'); a NotSupportedError without the popover attribute and an
// InvalidStateError outside the document; togglePopover's force as a boolean or { force }; and
// beforetoggle (cancelable only when opening) and toggle with oldState and newState. happy-dom
// has no ToggleEvent, so both are plain events with those two fields. happy-dom reflects the
// popover attribute, shows [popover] elements and has getAnimations, so none of those is added.
// Left out, so a test of them runs in a browser: toggle fires at once where a browser queues it;
// no top layer, light dismiss or stack of auto popovers; :popover-open only as a whole selector
// or under :not(); and a popover that leaves the document or loses its attribute is forgotten
// when its state is next read, so one put back before that still counts as open.
if (!('showPopover' in HTMLElement.prototype)) {
  const open = new WeakSet<Element>();

  // Whether element is an open popover, forgetting one that left the document or lost its
  // attribute, as the spec closes those.
  function isOpen(element: Element): boolean {
    if (open.has(element) && !(element.isConnected && element.hasAttribute('popover'))) {
      open.delete(element);
    }
    return open.has(element);
  }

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
    if (isOpen(element) === opening) {
      return;
    }
    if (!element.isConnected) {
      throw new DOMException('The popover is not in a document.', 'InvalidStateError');
    }
    if (!element.dispatchEvent(toggleEvent('beforetoggle', opening)) && opening) {
      return;
    }
    if (opening) {
      open.add(element);
    } else {
      open.delete(element);
    }
    element.dispatchEvent(toggleEvent('toggle', opening));
  }

  // The state a selector of :popover-open asks for, or undefined for any other selector.
  function popoverOpenSelector(selector: string): boolean | undefined {
    const trimmed = selector.trim();
    if (trimmed === ':popover-open') return true;
    if (trimmed === ':not(:popover-open)') return false;
    if (trimmed.includes(':popover-open')) {
      throw new DOMException(
        `The test setup supports :popover-open only alone or under :not(), not in ${selector}.`,
        'SyntaxError',
      );
    }
    return undefined;
  }

  const { matches, closest } = Element.prototype;

  Object.assign(Element.prototype, {
    matches(this: Element, selector: string) {
      const wanted = popoverOpenSelector(selector);
      return wanted === undefined ? matches.call(this, selector) : isOpen(this) === wanted;
    },
    closest(this: Element, selector: string) {
      const wanted = popoverOpenSelector(selector);
      if (wanted === undefined) return closest.call(this, selector);
      for (let element: Element | null = this; element; element = element.parentElement) {
        if (isOpen(element) === wanted) return element;
      }
      return null;
    },
  });

  Object.assign(HTMLElement.prototype, {
    showPopover(this: HTMLElement) {
      setOpen(this, true);
    },
    hidePopover(this: HTMLElement) {
      setOpen(this, false);
    },
    togglePopover(this: HTMLElement, force?: boolean | { force?: boolean } | null) {
      const wanted = typeof force === 'object' && force !== null ? force.force : force;
      setOpen(this, wanted ?? !isOpen(this));
      return isOpen(this);
    },
  });
}
