// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type * as React from 'react';

/**
 * Where focus goes as a dialog, an alert dialog or a sheet opens or closes, in Base UI's terms (ADR
 * 0094): true or nothing for the default, false for nowhere, or a ref or a function that gives the
 * element. A function that gives true or null keeps the default. As the dialog opens, a function
 * that gives nothing keeps the default too; as it closes, nothing moves focus nowhere, as with
 * Base UI.
 */
export type FocusTarget =
  | boolean
  | React.RefObject<HTMLElement | null>
  | (() => HTMLElement | true | null | undefined);

type UiSdkTarget = 'none' | (() => HTMLElement | undefined) | undefined;

const tabbableSelector =
  'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable]:not([contenteditable="false"])';

function visibleControl(element: HTMLElement): boolean {
  const { visibility } = getComputedStyle(element);
  if (visibility === 'hidden' || visibility === 'collapse') return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.contentVisibility === 'hidden') return false;
  }
  return true;
}

// The first element in the content that Tab reaches, one with autofocus first, as Base UI's dialog
// picked by default, or the content itself when it holds none.
function firstTabbableIn(content: HTMLElement): HTMLElement {
  const tabbable = [...content.querySelectorAll<HTMLElement>(tabbableSelector)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(':disabled') &&
      !(element instanceof HTMLInputElement && element.type === 'hidden') &&
      element.closest('[hidden], [inert]') === null &&
      visibleControl(element),
  );
  return tabbable.find((element) => element.hasAttribute('autofocus')) ?? tabbable[0] ?? content;
}

function elementOf(target: Exclude<FocusTarget, boolean>): HTMLElement | true | null | undefined {
  return typeof target === 'function' ? target() : target.current;
}

/**
 * The opening target in UI SDK's terms: undefined keeps the part's default, the first control;
 * 'none' leaves focus alone; a function is read when focus moves. UI SDK puts focus on the content
 * when a function gives nothing, so a ref or a function that gives no element falls back to the
 * content's first control here.
 */
export function initialFocusOf(
  target: FocusTarget | undefined,
  content: React.RefObject<HTMLElement | null>,
): UiSdkTarget {
  if (target === undefined || target === true) return undefined;
  if (target === false) return 'none';
  return () => {
    const element = elementOf(target);
    if (element instanceof HTMLElement) return element;
    return content.current === null ? undefined : firstTabbableIn(content.current);
  };
}

/**
 * The closing target in UI SDK's terms: undefined keeps the part's default, the trigger or the
 * element focused before the dialog opened; 'none' leaves focus alone; a function is read when
 * focus moves. A function that gives nothing moves focus nowhere, as Base UI did: focus inside the
 * closing content falls to the body, and focus outside it stays.
 */
export function finalFocusOf(
  target: FocusTarget | undefined,
  content: React.RefObject<HTMLElement | null>,
): UiSdkTarget {
  if (target === undefined || target === true) return undefined;
  if (target === false) return 'none';
  return () => {
    const element = elementOf(target);
    if (element instanceof HTMLElement) return element;
    if (element !== undefined || typeof target !== 'function') return undefined;
    // UI SDK has no "nowhere" a function can give, so it gets the element that has focus once
    // focus has left the content.
    const active = document.activeElement;
    if (active instanceof HTMLElement && content.current?.contains(active)) active.blur();
    return document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  };
}

// The outside presses that a menu, a select, a combobox or a modal popover closed on. UI SDK hands
// one press to every layer it dismisses, the top one first, and on touch it does so before it
// prevents the press's default, so the mark is the press itself.
const consumed = new WeakSet<Event>();

/**
 * Marks an outside press that closed a popup which keeps the press from the page, as Base UI's
 * modal menu, select and combobox did, so a dialog under it stays open. A tooltip marks none.
 */
export function consumeOutsidePress(details: { reason: string; event?: Event }): void {
  if (details.reason === 'outside-press' && details.event !== undefined) {
    consumed.add(details.event);
  }
}

/**
 * Whether a dialog's close is an outside press that a popup above it already consumed, such as a
 * press or a tap on a sheet's backdrop while a menu in the sheet is open. UI SDK closes the dialog
 * along with the menu; Base UI's modal menu kept the press from the dialog, so only the menu
 * closed.
 */
export function isConsumedOutsidePress(details: { reason: string; event?: Event }): boolean {
  return (
    details.reason === 'outside-press' && details.event !== undefined && consumed.has(details.event)
  );
}

/**
 * The content's key handler, UI SDK's and the caller's, followed by a stop for Escape that the
 * dialog handled as the top layer: UI SDK prevents the default of an Escape it handles. Escape
 * meant for a layer above the dialog, such as a tooltip the pointer opened, goes on to UI SDK's
 * listener on the document.
 */
export function stopHandledEscape(partProps: Record<string, unknown>) {
  const handler = partProps.onKeyDown as ((event: React.KeyboardEvent) => void) | undefined;
  return (event: React.KeyboardEvent) => {
    handler?.(event);
    if (event.key !== 'Escape') return;
    if (event.nativeEvent.defaultPrevented) event.stopPropagation();
    // Stop React's walk to the enclosing screen, but let the native event reach the
    // document listener that dismisses a hovered tooltip above the dialog.
    else event.isPropagationStopped = () => true;
  };
}
