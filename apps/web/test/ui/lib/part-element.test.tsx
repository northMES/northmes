// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { slotted } from '../../../src/ui/lib/part-element.tsx';

afterEach(cleanup);

// A UI SDK part's render function hands over the part's props, its own data-slot among them.
const partProps = { 'data-slot': 'menu-item', role: 'menuitem', className: 'part' };

describe('slotted', () => {
  it("ADR0094 renders the part's props on its tag with the NorthMES data-slot over UI SDK's", () => {
    render(slotted('dropdown-menu-item', 'div')(partProps));

    const item = screen.getByRole('menuitem');
    expect(item.tagName).toBe('DIV');
    expect(item.getAttribute('data-slot')).toBe('dropdown-menu-item');
    expect(item.className).toBe('part');
  });

  it("ADR0094 a caller's render element takes the part's props, and extra props join them", () => {
    render(
      slotted('dropdown-menu-item', 'div', <a href="#orders">Orders</a>, {
        'data-variant': 'default',
      })(partProps),
    );

    const link = screen.getByRole('menuitem', { name: 'Orders' });
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('#orders');
    expect(link.getAttribute('data-slot')).toBe('dropdown-menu-item');
    expect(link.getAttribute('data-variant')).toBe('default');
  });
});
