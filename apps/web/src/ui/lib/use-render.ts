// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import * as React from 'react';

/**
 * The `render` composition prop with Base UI's meaning (ADR 0094): an element is rendered in place
 * of the default tag, cloned with the part's props merged into its own; a function is called with
 * the merged props (the ref among them) and the part's state, and returns the element to render.
 */
export type RenderProp<State = Record<string, unknown>> =
  | React.ReactElement
  | ((props: Record<string, unknown>, state: State) => React.ReactElement);

/** The props of a part rendered through `useRender`: the element's props plus `render`. */
export type UseRenderComponentProps<
  ElementType extends React.ElementType,
  State = Record<string, unknown>,
> = React.ComponentPropsWithRef<ElementType> & {
  render?: RenderProp<State> | undefined;
};

type Props = Record<string, unknown>;
type Handler = (...args: unknown[]) => unknown;

// Base UI's test: a prop named on + capital letter that holds a function or nothing.
function isEventHandler(key: string, value: unknown): boolean {
  return /^on[A-Z]/.test(key) && (typeof value === 'function' || value === undefined);
}

/**
 * Merges sets of props, left to right, as Base UI's `mergeProps` does: the rightmost set wins a
 * plain prop; class names join with the rightmost set's classes first; styles merge with the
 * rightmost values winning, and an empty or missing class name or style keeps the earlier one;
 * event handlers of every set run, the rightmost first, and a null handler counts as none. `ref` is
 * not merged.
 */
export function mergeProps<ElementType extends React.ElementType = 'div'>(
  ...sets: ReadonlyArray<Partial<React.ComponentPropsWithRef<ElementType>> | undefined>
): React.ComponentPropsWithRef<ElementType> {
  const merged: Props = {};
  for (const set of sets) {
    if (set === undefined) continue;
    for (const [key, value] of Object.entries(set as Props)) {
      const previous = merged[key];
      if (key === 'className') {
        merged[key] = value && previous ? `${value} ${previous}` : value || previous;
      } else if (key === 'style') {
        merged[key] =
          previous && value ? { ...(previous as object), ...(value as object) } : value || previous;
      } else if (isEventHandler(key, value)) {
        merged[key] = chain(previous as Handler | undefined, value as Handler | undefined);
      } else {
        merged[key] = value;
      }
    }
  }
  return merged as React.ComponentPropsWithRef<ElementType>;
}

function chain(left: Handler | undefined, right: Handler | undefined): Handler | undefined {
  if (right == null) return left;
  if (left == null) return right;
  return (...args) => {
    const result = right(...args);
    left(...args);
    return result;
  };
}

// Base UI's mapping of state to data attributes: true sets an empty attribute, another truthy value
// its string, and a falsy value none.
function stateAttributes(state: Props): Props {
  const attributes: Props = {};
  for (const [key, value] of Object.entries(state)) {
    if (value === true) attributes[`data-${key.toLowerCase()}`] = '';
    else if (value) attributes[`data-${key.toLowerCase()}`] = String(value);
  }
  return attributes;
}

type AnyRef<T> = React.Ref<T> | undefined;

function setRef<T>(ref: AnyRef<T>, node: T | null): (() => void) | undefined {
  if (typeof ref === 'function') return ref(node) ?? undefined;
  if (ref) (ref as React.RefObject<T | null>).current = node;
  return undefined;
}

/** One callback ref that hands the node to every given ref, stable while the refs are. */
export function useMergedRef<T>(...refs: AnyRef<T>[]): React.RefCallback<T> | undefined {
  return React.useMemo(() => {
    if (refs.every((ref) => ref == null)) return undefined;
    return (node: T | null) => {
      const cleanups = refs.map((ref) => setRef(ref, node));
      return () => {
        refs.forEach((ref, index) => {
          const cleanup = cleanups[index];
          if (typeof cleanup === 'function') cleanup();
          else setRef(ref, null);
        });
      };
    };
  }, refs);
}

export interface UseRenderParameters<State extends Props> {
  /** The tag rendered when the caller gives no `render`. Default `div`. */
  readonly defaultTagName?: keyof React.JSX.IntrinsicElements;
  /** The part's props, the caller's merged in, `ref` included. */
  readonly props?: object;
  readonly render?: RenderProp<State> | undefined;
  /** The part's state, passed to a render function and set as data-* attributes. */
  readonly state?: State;
}

/**
 * Renders a part: the default tag, or the caller's `render` element or function, with the part's
 * props and its state as data attributes (a prop of the same name wins over the state). The ref in
 * the props and the render element's own ref both get the node. A default `button` is type button.
 *
 * Base UI's useRender and mergeProps do more than this, and none of it is here: the
 * `preventBaseUIHandler` event method, a `ref` parameter apart from the props, the `enabled`
 * switch, `stateAttributesMapping`, an array of prop sets or a props getter function in
 * mergeProps, and the empty `alt` that Base UI gives a default `img`.
 */
export function useRender<State extends Props = Props>({
  defaultTagName = 'div',
  props = {},
  render,
  state = {} as State,
}: UseRenderParameters<State>): React.ReactElement {
  const elementRef = React.isValidElement(render)
    ? ((render.props as { ref?: AnyRef<unknown> }).ref ?? undefined)
    : undefined;
  const ref = useMergedRef((props as { ref?: AnyRef<unknown> }).ref, elementRef);
  const outProps: Props = { ...stateAttributes(state), ...props, ref };

  if (typeof render === 'function') return render(outProps, state);
  if (React.isValidElement(render)) {
    const merged = mergeProps(outProps, render.props as Props) as Props;
    if (render.type === 'button') merged.type ??= 'button';
    merged.ref = ref;
    return React.cloneElement(render, merged);
  }
  if (defaultTagName === 'button') {
    return React.createElement('button', { type: 'button', ...outProps });
  }
  return React.createElement(defaultTagName, outProps);
}
