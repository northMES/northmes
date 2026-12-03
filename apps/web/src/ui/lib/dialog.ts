// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type * as React from 'react';

/**
 * Where focus goes as a dialog, an alert dialog or a sheet opens or closes, in Base UI's terms (ADR
 * 0094): true or nothing for the default, false for nowhere, or a ref or a function that gives the
 * element. A function that gives true, null or nothing leaves the default in place; it cannot give
 * false, which UI SDK takes only as the prop.
 */
export type FocusTarget =
  | boolean
  | React.RefObject<HTMLElement | null>
  | (() => HTMLElement | true | null | undefined);

type UiSdkTarget = 'none' | (() => HTMLElement | undefined) | undefined;

/**
 * The same target in UI SDK's terms: undefined keeps the part's default (for an opening dialog the
 * first control, for a closing one the trigger or the element focused before it opened), 'none'
 * leaves focus alone, and a function is read when focus moves.
 */
export function focusTargetOf(target: FocusTarget | undefined): UiSdkTarget {
  if (target === undefined || target === true) return undefined;
  if (target === false) return 'none';
  return () => {
    const element = typeof target === 'function' ? target() : target.current;
    return element instanceof HTMLElement ? element : undefined;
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
