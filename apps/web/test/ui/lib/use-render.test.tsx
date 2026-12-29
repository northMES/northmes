// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  mergeProps,
  type UseRenderComponentProps,
  useRender,
} from '../../../src/ui/lib/use-render.ts';

afterEach(cleanup);

// A part built the way the badge builds its own, and breadcrumb and sidebar as they move: own classes merged with the
// caller's props, the state as data attributes, and the caller's render element or function.
function Part({
  className,
  render: renderProp,
  active = false,
  ...props
}: UseRenderComponentProps<'span', { slot: string; active: boolean }> & { active?: boolean }) {
  return useRender({
    defaultTagName: 'span',
    props: mergeProps<'span'>({ className: `part ${className ?? ''}`.trim() }, props),
    render: renderProp,
    state: { slot: 'part', active },
  });
}

describe('mergeProps', () => {
  it('ADR0094 the rightmost set wins a plain prop, and an undefined plain prop still overwrites', () => {
    expect(mergeProps<'a'>({ href: '/a', title: 'a' }, { href: '/b', title: undefined })).toEqual({
      href: '/b',
      title: undefined,
    });
  });

  it("ADR0094 class names join with the rightmost set's classes first", () => {
    expect(mergeProps<'span'>({ className: 'own' }, { className: 'caller' }).className).toBe(
      'caller own',
    );
    expect(mergeProps<'span'>({ className: 'own' }, {}).className).toBe('own');
  });

  it('ADR0094 an empty or undefined later class name or style keeps the earlier one, as Base UI does', () => {
    expect(mergeProps<'span'>({ className: 'own' }, { className: '' }).className).toBe('own');
    expect(mergeProps<'span'>({ className: 'own' }, { className: undefined }).className).toBe(
      'own',
    );
    expect(mergeProps<'span'>({ style: { margin: 1 } }, { style: undefined }).style).toEqual({
      margin: 1,
    });
  });

  it("ADR0094 styles merge with the rightmost set's values winning", () => {
    expect(
      mergeProps<'span'>({ style: { color: 'red', margin: 1 } }, { style: { color: 'blue' } })
        .style,
    ).toEqual({ color: 'blue', margin: 1 });
  });

  it('ADR0094 event handlers of every set run, the rightmost first, and an undefined handler keeps the others', () => {
    const calls: string[] = [];
    const merged = mergeProps<'button'>(
      { onClick: () => calls.push('own') },
      { onClick: () => calls.push('caller') },
      { onClick: undefined },
    );

    merged.onClick?.({} as never);

    expect(calls).toEqual(['caller', 'own']);
  });

  it('ADR0094 a null handler is no handler: a later handler runs alone and nothing calls null', () => {
    const calls: string[] = [];
    const merged = mergeProps<'button'>({ onClick: null } as never, {
      onClick: () => calls.push('caller'),
    });

    expect(() => merged.onClick?.({} as never)).not.toThrow();
    expect(calls).toEqual(['caller']);
  });
});

describe('useRender', () => {
  it('ADR0094 renders the default tag with the merged props and the state as data attributes', () => {
    render(
      <Part id="p" aria-label="Part" active>
        Text
      </Part>,
    );

    const part = screen.getByLabelText('Part');
    expect(part.tagName).toBe('SPAN');
    expect(part.id).toBe('p');
    expect(part.className).toBe('part');
    expect(part.getAttribute('data-slot')).toBe('part');
    expect(part.getAttribute('data-active')).toBe('');
    expect(part.textContent).toBe('Text');
  });

  it('ADR0094 a false state value sets no data attribute, and a caller data attribute wins over the state', () => {
    render(<Part aria-label="Part" data-slot="caller-slot" />);

    const part = screen.getByLabelText('Part');
    expect(part.hasAttribute('data-active')).toBe(false);
    expect(part.getAttribute('data-slot')).toBe('caller-slot');
  });

  it("ADR0094 a default button tag is type button, and the caller's type wins", () => {
    function Action(props: UseRenderComponentProps<'button'>) {
      return useRender({ defaultTagName: 'button', props: mergeProps<'button'>({}, props) });
    }
    render(
      <>
        <Action>Plain</Action>
        <Action type="submit">Submit</Action>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Plain' }).getAttribute('type')).toBe('button');
    expect(screen.getByRole('button', { name: 'Submit' }).getAttribute('type')).toBe('submit');
  });

  it('ADR0094 a render element is cloned with the merged props, its own props winning, its classes first and both click handlers run', () => {
    const calls: string[] = [];
    render(
      <Part
        className="caller"
        title="from part"
        onClick={() => calls.push('part')}
        render={
          <button
            type="submit"
            title="from element"
            className="element"
            onClick={() => calls.push('element')}
          />
        }
      >
        Orders
      </Part>,
    );

    const button = screen.getByRole('button', { name: 'Orders' });
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.getAttribute('title')).toBe('from element');
    expect(button.className).toBe('element part caller');
    expect(button.getAttribute('data-slot')).toBe('part');

    fireEvent.click(button);
    expect(calls).toEqual(['element', 'part']);
  });

  it("ADR0094 the caller's ref and the render element's ref both get the rendered node", () => {
    const callerRef = createRef<HTMLElement>();
    const elementRef = createRef<HTMLAnchorElement>();
    render(
      <Part ref={callerRef} render={<a href="#x" ref={elementRef} />}>
        X
      </Part>,
    );

    const link = screen.getByRole('link', { name: 'X' });
    expect(callerRef.current).toBe(link);
    expect(elementRef.current).toBe(link);
  });

  it('ADR0094 a render function is called with the merged props, the ref among them, and the state', () => {
    const callerRef = createRef<HTMLElement>();
    const renderFn = vi.fn((props: Record<string, unknown>, state: { active: boolean }) => (
      <em {...props} data-seen-active={String(state.active)} />
    ));
    render(
      <Part ref={callerRef} aria-label="Fn" render={renderFn}>
        F
      </Part>,
    );

    const part = screen.getByLabelText('Fn');
    expect(part.tagName).toBe('EM');
    expect(part.className).toBe('part');
    expect(part.getAttribute('data-slot')).toBe('part');
    expect(part.getAttribute('data-seen-active')).toBe('false');
    expect(callerRef.current).toBe(part);
    expect(renderFn.mock.calls[0]?.[1]).toEqual({ slot: 'part', active: false });
  });
});
