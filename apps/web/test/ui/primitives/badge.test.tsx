// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Badge } from '../../../src/ui/primitives/badge.tsx';

afterEach(cleanup);

// The status badge styles key on data-tone and the variants on data-variant; the slot is for the
// design rules.
describe('Badge', () => {
  it('E04-S01 a badge is a span with its slot and the default variant', () => {
    render(<Badge>Draft</Badge>);

    const badge = screen.getByText('Draft');
    expect(badge.tagName).toBe('SPAN');
    expect(badge.getAttribute('data-slot')).toBe('badge');
    expect(badge.getAttribute('data-variant')).toBe('default');
  });

  it("E04-S01 a badge carries the caller's variant, data attributes and ARIA", () => {
    render(
      <Badge variant="outline" data-tone="late" aria-hidden>
        3
      </Badge>,
    );

    const badge = screen.getByText('3');
    expect(badge.getAttribute('data-variant')).toBe('outline');
    expect(badge.getAttribute('data-tone')).toBe('late');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
  });

  // The merge order itself is pinned with neutral names in use-render.test.tsx.
  it("E04-S01 a badge keeps its own class names and adds the caller's after them", () => {
    render(<Badge className="caller-a caller-b">R-1</Badge>);

    const classes = screen.getByText('R-1').className.split(' ');
    expect(classes.length).toBeGreaterThan(2);
    expect(classes.slice(-2)).toEqual(['caller-a', 'caller-b']);
  });

  it("E04-S01 a badge renders as the caller's element with its slot, variant and class, and forwards its ref", () => {
    const ref = createRef<HTMLElement>();
    render(
      <Badge ref={ref} variant="secondary" className="caller" render={<a href="#orders" />}>
        Orders
      </Badge>,
    );

    const link = screen.getByRole('link', { name: 'Orders' });
    expect(link.getAttribute('href')).toBe('#orders');
    expect(link.getAttribute('data-slot')).toBe('badge');
    expect(link.getAttribute('data-variant')).toBe('secondary');
    expect(link.className.split(' ')).toContain('caller');
    expect(ref.current).toBe(link);
  });
});
