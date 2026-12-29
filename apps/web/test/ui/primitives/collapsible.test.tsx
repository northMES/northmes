// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../src/ui/primitives/collapsible.tsx';
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from '../../../src/ui/primitives/sidebar.tsx';

afterEach(cleanup);

/** A module of the permission checklist: a section named by its heading, opened by a button in it. */
function Module({ onChange }: { onChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        onChange?.(next);
        setOpen(next);
      }}
      render={<section aria-labelledby="orders-heading" />}
      className="border-t border-border pt-2"
    >
      <h3 id="orders-heading">
        <CollapsibleTrigger className="group flex min-h-11 w-full">Orders</CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <ul>
          <li>Read orders</li>
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

// Callers key their chevrons on the trigger's data-panel-open (group-data-[panel-open]).
describe('Collapsible', () => {
  it('lets an enabled trigger open the panel beside a disabled trigger', async () => {
    const user = userEvent.setup();
    render(
      <Collapsible>
        <CollapsibleTrigger>Show orders</CollapsibleTrigger>
        <CollapsibleTrigger disabled>Unavailable</CollapsibleTrigger>
        <CollapsibleContent>Order list</CollapsibleContent>
      </Collapsible>,
    );
    const enabled = screen.getByRole('button', { name: 'Show orders' });
    await user.click(enabled);
    expect(enabled.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Unavailable' }));
    expect(enabled.getAttribute('aria-expanded')).toBe('true');
  });

  it('E04-S01 a closed collapsible reports aria-expanded false and leaves its panel out of the page', () => {
    render(<Module />);

    const trigger = screen.getByRole('button', { name: 'Orders' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('data-slot')).toBe('collapsible-trigger');
    expect(trigger.hasAttribute('data-panel-open')).toBe(false);
    expect(trigger.getAttribute('type')).toBe('button');
    expect(screen.queryByText('Read orders')).toBeNull();
  });

  it('E04-S01 a click opens the panel the trigger controls, and marks the trigger and the root open', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Module onChange={onChange} />);

    const trigger = screen.getByRole('button', { name: 'Orders' });
    await user.click(trigger);

    expect(onChange.mock.calls).toEqual([[true]]);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.hasAttribute('data-panel-open')).toBe(true);
    const panel = screen.getByText('Read orders').closest('[data-slot="collapsible-content"]');
    expect(panel).not.toBeNull();
    expect(trigger.getAttribute('aria-controls')).toBe(panel?.id);
    const root = screen.getByRole('region', { name: 'Orders' });
    expect(root.tagName).toBe('SECTION');
    expect(root.getAttribute('data-slot')).toBe('collapsible');
    expect(root.hasAttribute('data-open')).toBe(true);

    await user.click(trigger);

    expect(onChange.mock.calls).toEqual([[true], [false]]);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.hasAttribute('data-panel-open')).toBe(false);
    expect(screen.queryByText('Read orders')).toBeNull();
  });

  it('E04-S01 Enter and Space toggle the panel and focus stays on the trigger', async () => {
    const user = userEvent.setup();
    render(<Module />);

    await user.tab();
    const trigger = screen.getByRole('button', { name: 'Orders' });
    expect(document.activeElement).toBe(trigger);

    await user.keyboard('{Enter}');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard(' ');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it("E04-S01 an uncontrolled collapsible starts open from defaultOpen and keeps the trigger's own attributes and the panel's slot, as the Gantt details fold them", async () => {
    const user = userEvent.setup();
    render(
      <Collapsible defaultOpen className="grid gap-1.5">
        <h3>
          <CollapsibleTrigger
            data-section-toggle
            aria-label="Run, 3 operations"
            className="group/fold"
          >
            Run
          </CollapsibleTrigger>
        </h3>
        <CollapsibleContent className="ps-5">Operation 10</CollapsibleContent>
      </Collapsible>,
    );

    const trigger = screen.getByRole('button', { name: 'Run, 3 operations' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.hasAttribute('data-section-toggle')).toBe(true);
    expect(trigger.hasAttribute('data-panel-open')).toBe(true);
    const panel = screen.getByText('Operation 10');
    expect(panel.getAttribute('data-slot')).toBe('collapsible-content');
    expect(trigger.closest('[data-slot="collapsible"]')?.hasAttribute('data-open')).toBe(true);

    await user.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.hasAttribute('data-panel-open')).toBe(false);
    expect(screen.queryByText('Operation 10')).toBeNull();
  });

  it('E04-S01 a collapsible rendered as a sidebar menu item, with a sidebar menu button as its trigger, keeps both elements and their attributes', async () => {
    const user = userEvent.setup();
    function Group() {
      const [open, setOpen] = useState(false);
      return (
        <SidebarProvider>
          <ul>
            <Collapsible open={open} onOpenChange={setOpen} render={<SidebarMenuItem />}>
              <CollapsibleTrigger
                aria-current="true"
                render={<SidebarMenuButton />}
                className="bg-sidebar-accent"
              >
                Planning
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul>
                  <li>Orders</li>
                </ul>
              </CollapsibleContent>
            </Collapsible>
          </ul>
        </SidebarProvider>
      );
    }
    render(<Group />);

    const trigger = screen.getByRole('button', { name: 'Planning' });
    expect(trigger.getAttribute('data-sidebar')).toBe('menu-button');
    expect(trigger.getAttribute('aria-current')).toBe('true');
    const item = trigger.parentElement;
    expect(item?.tagName).toBe('LI');
    expect(item?.getAttribute('data-sidebar')).toBe('menu-item');

    await user.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.hasAttribute('data-panel-open')).toBe(true);
    expect(item?.hasAttribute('data-open')).toBe(true);
    expect(screen.getByText('Orders')).toBeDefined();
  });

  it('E04-S01 a disabled trigger says so with aria-disabled, stays in the tab order, and neither a click nor Enter opens the panel, as with Base UI', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Collapsible onOpenChange={onOpenChange}>
        <CollapsibleTrigger disabled>Orders</CollapsibleTrigger>
        <CollapsibleContent>Read orders</CollapsibleContent>
      </Collapsible>,
    );

    const trigger = screen.getByRole('button', { name: 'Orders' });
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    expect(trigger.hasAttribute('disabled')).toBe(false);

    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.keyboard('{Enter}');
    await user.click(trigger);

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Read orders')).toBeNull();
  });

  it('E04-S01 closing the panel while focus is inside it moves focus to the trigger', async () => {
    const user = userEvent.setup();
    function Codes() {
      const [open, setOpen] = useState(true);
      return (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger>Recovery codes</CollapsibleTrigger>
          <CollapsibleContent>
            <button type="button" onClick={() => setOpen(false)}>
              Done
            </button>
          </CollapsibleContent>
        </Collapsible>
      );
    }
    render(<Codes />);

    await user.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Recovery codes' }));
  });
});
