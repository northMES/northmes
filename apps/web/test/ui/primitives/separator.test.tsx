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
    expect(separator.className).toContain('data-horizontal:h-px');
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

  it("E04-S01 a separator merges the caller's class names after its own", () => {
    render(<Separator className="absolute inset-0" />);

    const classes = screen.getByRole('separator').className.split(' ');
    expect(classes).toContain('bg-border');
    expect(classes.slice(-2)).toEqual(['absolute', 'inset-0']);
  });

  it("E04-S01 a sidebar separator keeps the sidebar's slot and data attribute that its styles and the design rules key on", () => {
    render(<SidebarSeparator />);

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('data-slot')).toBe('sidebar-separator');
    expect(separator.getAttribute('data-sidebar')).toBe('separator');
    expect(separator.className).toContain('bg-sidebar-border');
  });

  it('E04-S01 a field separator draws a separator behind its label', () => {
    render(<FieldSeparator>or</FieldSeparator>);

    const separator = screen.getByRole('separator');
    expect(separator.getAttribute('data-slot')).toBe('separator');
    expect(separator.className).toContain('top-1/2');
    expect(screen.getByText('or').getAttribute('data-slot')).toBe('field-separator-content');
  });
});
