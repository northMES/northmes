// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import type * as React from 'react';
import { type RenderProp, useRender } from '#ui/lib/use-render.ts';

/**
 * A UI SDK part's element with Base UI's render meaning (ADR 0094): the caller's element wins its
 * own props, and UI SDK's ref and the element's ref both get the node.
 */
export function PartElement({
  tag,
  props,
  render,
  state,
}: {
  tag: keyof React.JSX.IntrinsicElements;
  props: Record<string, unknown>;
  render?: RenderProp;
  state?: Record<string, unknown>;
}) {
  return useRender({
    defaultTagName: tag,
    props,
    render,
    state: typeof render === 'function' ? state : undefined,
  });
}

// Space on a trigger can move focus to Close before keyup. Only release a press begun here.
const spacePressed = new WeakSet<HTMLElement>();

// UI SDK handles keyboard activation for triggers. Its close parts expect a native click.
function customButton(slot: string, props: Record<string, unknown>) {
  const disabled =
    props.disabled || props['aria-disabled'] === true || props['aria-disabled'] === 'true';
  const button = { role: 'button', tabIndex: 0, ...props };
  if (disabled)
    return {
      ...button,
      'aria-disabled': true,
      tabIndex: -1,
      onClick: undefined,
      onKeyDown: undefined,
      onKeyUp: undefined,
    };
  if (!slot.endsWith('-close')) return button;

  const keys = props as React.HTMLAttributes<HTMLElement>;
  return {
    ...button,
    onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
      keys.onKeyDown?.(event);
      if (event.defaultPrevented || event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') event.preventDefault();
      if (event.key === ' ' && !event.repeat) spacePressed.add(event.currentTarget);
      if (event.key === 'Enter' && !event.repeat) event.currentTarget.click();
    },
    onKeyUp(event: React.KeyboardEvent<HTMLElement>) {
      keys.onKeyUp?.(event);
      if (event.key !== ' ' || event.target !== event.currentTarget) return;
      if (spacePressed.delete(event.currentTarget) && !event.defaultPrevented)
        event.currentTarget.click();
    },
    onBlur(event: React.FocusEvent<HTMLElement>) {
      spacePressed.delete(event.currentTarget);
      keys.onBlur?.(event);
    },
  };
}

/** The dialog, alert dialog and sheet share the same button and custom render contract. */
export function buttonPart(slot: string, render: RenderProp | undefined, nativeButton: boolean) {
  return (partProps: Record<string, unknown>, state?: object) => {
    const { type, 'data-slot': _slot, ...own } = partProps;
    // A custom Button keeps its own slot. Mark dismissal independently so
    // the shell can allow it through a paused page's portal.
    if (slot === 'alert-dialog-cancel' || slot === 'dialog-close' || slot === 'sheet-close')
      own['data-dialog-dismiss'] = '';
    const props = render === undefined ? { ...own, 'data-slot': slot } : own;
    return (
      <PartElement
        tag="button"
        props={nativeButton ? { ...props, type } : customButton(slot, props)}
        render={render}
        state={typeof render === 'function' && state ? { ...state } : undefined}
      />
    );
  };
}

/**
 * A render function for a UI SDK part that keeps the NorthMES data-slot over the one UI SDK sets,
 * renders the caller's render element if there is one, and adds extra props.
 */
export function slotted(
  slot: string,
  tag: keyof React.JSX.IntrinsicElements,
  render?: RenderProp,
  extra?: Record<string, unknown>,
) {
  return (partProps: Record<string, unknown>, state?: object) => (
    <PartElement
      tag={tag}
      props={{ ...partProps, ...extra, 'data-slot': slot }}
      render={render}
      state={typeof render === 'function' && state ? { ...state } : undefined}
    />
  );
}
