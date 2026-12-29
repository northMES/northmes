// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import * as React from 'react';
import { useMergedRef } from '#ui/lib/use-render.ts';

/**
 * The element a menu, select, combobox or popover renders its content into: the content of the
 * dialog, alert dialog or sheet around it, or else the body, as Base UI's portal put it (ADR
 * 0094). UI SDK keeps Tab inside a dialog only for keys that start inside the dialog's element, so
 * a popup in the body would let Tab leave the dialog once it closes.
 */
export const PopupContainer = React.createContext<HTMLElement | null>(null);

/** The element the popup's content goes into. */
export function usePopupContainer(): HTMLElement {
  return React.useContext(PopupContainer) ?? document.body;
}

/**
 * The dialog content's element for `PopupContainer`, set once it mounts, a ref that also hands the
 * node to the caller's ref, as `useRender` merges refs, and the node as a ref object for the
 * content's focus targets.
 */
export function useContainerRef<T extends HTMLElement>(
  ref: React.Ref<T> | undefined,
): [T | null, React.RefCallback<T>, React.RefObject<T | null>] {
  const [node, setNode] = React.useState<T | null>(null);
  const current = React.useRef<T | null>(null);
  const own = React.useCallback((element: T | null) => {
    current.current = element;
    setNode(element);
  }, []);
  const merged = useMergedRef<T>(own, ref) as React.RefCallback<T>;
  return [node, merged, current];
}
