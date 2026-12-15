// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FieldSeparator } from '../../../src/ui/primitives/field.tsx';
import { Separator } from '../../../src/ui/primitives/separator.tsx';
import { SidebarSeparator } from '../../../src/ui/primitives/sidebar.tsx';

afterEach(cleanup);

// The classes key on data-orientation through the data-horizontal and data-vertical variants.
describe('Separator', () => {
  it('E04-S01 a separator is announced as a horizontal separator by default, with its slot and orientation for styling', () => {
    render(<Separator />);

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('aria-orientation')).toBe('horizontal');
    expect(separator.getAttribute('data-orientation')).toBe('horizontal');
    expect(separator.getAttribute('data-slot')).toBe('separator');
  });

  it('E04-S01 a vertical separator is announced as vertical and carries the vertical orientation for styling', () => {
    render(<Separator orientation="vertical" />);

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('aria-orientation')).toBe('vertical');
    expect(separator.getAttribute('data-orientation')).toBe('vertical');
  });

  // happy-dom focuses any element on focus(), so the test reads the tab order instead.
  it('E04-S01 a separator is left out of the tab order', () => {
    render(<Separator />);

    expect(screen.getByRole('separator').hasAttribute('tabindex')).toBe(false);
  });

  it("E04-S01 a separator keeps its default classes alongside the caller's classes", () => {
    const { rerender } = render(<Separator />);
    const defaults = [...screen.getByRole('separator').classList];
    expect(defaults.length).toBeGreaterThan(0);

    rerender(<Separator className="caller-divider caller-section" />);
    expect([...screen.getByRole('separator').classList]).toEqual(
      expect.arrayContaining([...defaults, 'caller-divider', 'caller-section']),
    );
  });

  it("E04-S01 a sidebar separator keeps the sidebar's slot and data attribute that its styles and the design rules key on", () => {
    render(<SidebarSeparator />);

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('data-slot')).toBe('sidebar-separator');
    expect(separator.getAttribute('data-sidebar')).toBe('separator');
  });

  it('E04-S01 a field separator preserves the wrapper, divider and label slots', () => {
    render(<FieldSeparator>or</FieldSeparator>);

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('data-slot')).toBe('separator');
    expect(separator.parentElement?.getAttribute('data-slot')).toBe('field-separator');
    expect(screen.getByText('or').getAttribute('data-slot')).toBe('field-separator-content');
  });
});
