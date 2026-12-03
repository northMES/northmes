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
}: {
  tag: keyof React.JSX.IntrinsicElements;
  props: Record<string, unknown>;
  render?: RenderProp;
}) {
  return useRender({ defaultTagName: tag, props, render });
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
  return (partProps: Record<string, unknown>) => (
    <PartElement tag={tag} props={{ ...partProps, ...extra, 'data-slot': slot }} render={render} />
  );
}
