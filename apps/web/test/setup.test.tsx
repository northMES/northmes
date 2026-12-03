// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { afterEach, describe, expect, it } from 'vitest';

// happy-dom 21 has no Popover API, which UI SDK opens its popups with (ADR 0094), so the web
// test setup adds it. These tests hold the parts of the HTML spec that a popup's code can see.

type Toggle = Event & { oldState?: string; newState?: string };

function popover(): HTMLElement {
  const element = document.createElement('div');
  element.setAttribute('popover', '');
  document.body.append(element);
  return element;
}

// The toggle events an element fires, as type:oldState>newState.
function record(element: HTMLElement): string[] {
  const events: string[] = [];
  for (const type of ['beforetoggle', 'toggle']) {
    element.addEventListener(type, (event: Toggle) => {
      events.push(`${event.type}:${event.oldState}>${event.newState}`);
    });
  }
  return events;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('web test setup', () => {
  it('ADR0094 showPopover and hidePopover fire beforetoggle and toggle with the old and new state, once per change', () => {
    const element = popover();
    const events = record(element);

    element.showPopover();
    element.showPopover();
    element.hidePopover();
    element.hidePopover();

    expect(events).toEqual([
      'beforetoggle:closed>open',
      'toggle:closed>open',
      'beforetoggle:open>closed',
      'toggle:open>closed',
    ]);
  });

  it('ADR0094 togglePopover flips the state, takes a force argument and returns whether the popover is open', () => {
    const element = popover();

    expect(element.togglePopover()).toBe(true);
    expect(element.togglePopover(true)).toBe(true);
    expect(element.togglePopover()).toBe(false);
    expect(element.togglePopover(false)).toBe(false);
  });

  it('ADR0094 a cancelled beforetoggle keeps the popover closed and fires no toggle', () => {
    const element = popover();
    const events = record(element);
    element.addEventListener('beforetoggle', (event) => event.preventDefault());

    element.showPopover();
    expect(element.togglePopover()).toBe(false);
    expect(events).toEqual(['beforetoggle:closed>open', 'beforetoggle:closed>open']);
  });

  it('ADR0094 togglePopover takes the force argument as an object too, and null as no force', () => {
    const element = popover();

    expect(element.togglePopover({ force: true })).toBe(true);
    expect(element.togglePopover({ force: true })).toBe(true);
    expect(element.togglePopover(null as unknown as boolean)).toBe(false);
    expect(element.togglePopover({})).toBe(true);
    expect(element.togglePopover({ force: false })).toBe(false);
  });

  it('ADR0094 the beforetoggle of a closing popover cannot be cancelled', () => {
    const element = popover();
    element.showPopover();
    const cancelable: boolean[] = [];
    element.addEventListener('beforetoggle', (event) => {
      cancelable.push(event.cancelable);
      event.preventDefault();
    });

    element.hidePopover();

    expect(cancelable).toEqual([false]);
    expect(element.matches(':popover-open')).toBe(false);
  });

  it('ADR0094 showPopover, hidePopover and togglePopover throw a NotSupportedError on an element without the popover attribute', () => {
    const element = document.createElement('div');
    document.body.append(element);

    for (const call of [
      () => element.showPopover(),
      () => element.hidePopover(),
      () => element.togglePopover(),
    ]) {
      expect(call).toThrow(expect.objectContaining({ name: 'NotSupportedError' }));
    }
  });

  it('ADR0094 showPopover throws an InvalidStateError on a popover outside the document', () => {
    const element = document.createElement('div');
    element.popover = 'auto';

    expect(() => element.showPopover()).toThrow(
      expect.objectContaining({ name: 'InvalidStateError' }),
    );
  });

  it('ADR0094 :popover-open matches an open popover in matches and closest, alone and under :not', () => {
    const element = popover();
    const child = document.createElement('span');
    element.append(child);

    expect(element.matches(':popover-open')).toBe(false);
    expect(element.matches(':not(:popover-open)')).toBe(true);
    expect(child.closest(':popover-open')).toBeNull();

    element.showPopover();

    expect(element.matches(':popover-open')).toBe(true);
    expect(element.matches(':not(:popover-open)')).toBe(false);
    expect(child.closest(':popover-open')).toBe(element);
    expect(element.matches('div')).toBe(true);
  });

  it('ADR0094 the popover property reflects the popover attribute', () => {
    const element = document.createElement('div');

    element.popover = 'manual';

    expect(element.getAttribute('popover')).toBe('manual');
  });

  it('ADR0094 a popover that leaves the document or loses its popover attribute is no longer open', () => {
    const removed = popover();
    removed.showPopover();
    removed.remove();
    expect(removed.matches(':popover-open')).toBe(false);

    const plain = popover();
    plain.showPopover();
    plain.removeAttribute('popover');
    expect(plain.matches(':popover-open')).toBe(false);
  });

  it("ADR0094 happy-dom's own getAnimations returns an empty list, so the setup adds none", () => {
    expect(popover().getAnimations()).toEqual([]);
  });
});
