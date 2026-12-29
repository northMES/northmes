// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '../../../src/ui/primitives/breadcrumb.tsx';

afterEach(cleanup);

// The page frame's trail renders its crumbs through BreadcrumbLink with a router link as the
// render element; the e2e specs and the shell tests find the crumbs as links by name.
describe('Breadcrumb', () => {
  // The merge order itself is pinned with neutral names in use-render.test.tsx.
  it("E04-S01 a breadcrumb link is a link with its slot and own classes before the caller's", () => {
    render(
      <BreadcrumbLink href="#plants" className="caller">
        Plant
      </BreadcrumbLink>,
    );

    const link = screen.getByRole('link', { name: 'Plant' });
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('#plants');
    expect(link.getAttribute('data-slot')).toBe('breadcrumb-link');
    const classes = link.className.split(' ');
    expect(classes.length).toBeGreaterThan(1);
    expect(classes.at(-1)).toBe('caller');
  });

  it("E04-S01 a breadcrumb link renders as the caller's element, keeping that element's href and the link's slot, and forwards its ref", () => {
    const ref = createRef<HTMLAnchorElement>();
    function RouterLink(props: React.ComponentProps<'a'>) {
      return <a data-router="" {...props} />;
    }
    render(
      <BreadcrumbLink ref={ref} className="caller" render={<RouterLink href="#machines" />}>
        Machines
      </BreadcrumbLink>,
    );

    const link = screen.getByRole('link', { name: 'Machines' });
    expect(link.getAttribute('href')).toBe('#machines');
    expect(link.hasAttribute('data-router')).toBe(true);
    expect(link.getAttribute('data-slot')).toBe('breadcrumb-link');
    expect(link.className.split(' ')).toContain('caller');
    expect(ref.current).toBe(link);
  });

  it('E04-S01 a trail is a named navigation landmark with a list, the current page marked and the separators hidden', () => {
    render(
      <Breadcrumb aria-label="Breadcrumb">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href="#plant">Plant</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Machines</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>,
    );

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav.querySelectorAll('li[data-slot="breadcrumb-item"]')).toHaveLength(2);
    expect(screen.getByText('Machines').getAttribute('aria-current')).toBe('page');
    expect(
      nav.querySelector('[data-slot="breadcrumb-separator"]')?.getAttribute('aria-hidden'),
    ).toBe('true');
  });
});
