// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SidebarMenuButton, SidebarProvider } from '../../../src/ui/primitives/sidebar.tsx';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '../../../src/ui/primitives/tooltip.tsx';

afterEach(cleanup);

// The callers: the icon button and the Settings button (a button or a link as the trigger), the
// planning blocks (a gridcell or a button inside a grid row that names and describes itself, with
// a hover card) and the collapsed sidebar's menu buttons (a tooltip hidden while the sidebar is
// expanded). The link here stands in for a trigger that is not a button.
function Cell({ onKeyDown }: { onKeyDown?: (event: React.KeyboardEvent) => void }) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the board's key handler around its blocks.
    <div data-row="" onKeyDown={onKeyDown}>
      <button type="button">Before</button>
      <Tooltip>
        <TooltipTrigger
          render={
            <a
              href="#order-1003"
              aria-label="1003.20"
              aria-describedby="facts"
              data-job-order="1003.20"
            />
          }
        >
          1003.20
        </TooltipTrigger>
        <TooltipContent role="tooltip" side="bottom" align="start" className="caller">
          <span>Late by 2 h</span>
        </TooltipContent>
      </Tooltip>
      <span id="facts">Late</span>
    </div>
  );
}

describe('Tooltip', () => {
  it('passes the current open state to a trigger render function', async () => {
    render(
      <Tooltip>
        <TooltipTrigger
          render={(props, state) => (
            <button type="button" {...props}>
              {state.open ? 'Showing' : 'Show'}
            </button>
          )}
        />
        <TooltipContent>Help</TooltipContent>
      </Tooltip>,
    );
    await userEvent.setup().tab();
    await screen.findByRole('tooltip');
    expect(screen.getByRole('button').textContent).toBe('Showing');
  });

  it('honours a controlled open request when the content becomes visible again', async () => {
    const view = (hidden: boolean) => (
      <Tooltip open>
        <TooltipTrigger>Orders</TooltipTrigger>
        <TooltipContent hidden={hidden}>Orders hint</TooltipContent>
      </Tooltip>
    );
    const { rerender } = render(view(false));
    await screen.findByRole('tooltip');
    rerender(view(true));
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    rerender(view(false));
    expect((await screen.findByRole('tooltip')).textContent).toBe('Orders hint');
  });
  it('E04-S01 keyboard focus opens the tooltip at once, and Escape closes it with focus kept on the trigger', async () => {
    const user = userEvent.setup();
    render(<Cell />);

    await user.tab();
    await user.tab();
    const cell = screen.getByRole('link', { name: '1003.20' });
    expect(document.activeElement).toBe(cell);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.textContent).toBe('Late by 2 h');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(document.activeElement).toBe(cell);
  });

  it('E04-S01 focus from a script on a focus-visible trigger opens the tooltip, as on the board when a key moves focus', async () => {
    render(<Cell />);

    act(() => screen.getByRole('link').focus());

    expect((await screen.findByRole('tooltip')).textContent).toBe('Late by 2 h');
  });

  it("plan 07 Escape that closes the tooltip stops at the trigger, and the next Escape reaches the grid's Escape stack", async () => {
    const user = userEvent.setup();
    const gridEscapes = vi.fn();
    render(<Cell onKeyDown={(event) => event.key === 'Escape' && gridEscapes()} />);
    act(() => screen.getByRole('link').focus());
    await screen.findByRole('tooltip');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(gridEscapes).not.toHaveBeenCalled();

    await user.keyboard('{Escape}');
    expect(gridEscapes).toHaveBeenCalledTimes(1);
  });

  it('E04-S01 resting the pointer on the trigger opens the tooltip, and moving on closes it', async () => {
    const user = userEvent.setup();
    render(<Cell />);

    await user.hover(screen.getByRole('link'));
    expect(await screen.findByRole('tooltip')).toBeDefined();

    await user.unhover(screen.getByRole('link'));
    await user.pointer({ target: document.body, coords: { x: 300, y: 300 } });
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
  });

  it("E04-S01 the trigger keeps its caller's name and description and gains none from the tooltip, nor a button type on a link", () => {
    render(<Cell />);

    const cell = screen.getByRole('link');
    expect(cell.getAttribute('aria-label')).toBe('1003.20');
    expect(cell.getAttribute('aria-describedby')).toBe('facts');
    expect(cell.hasAttribute('aria-labelledby')).toBe(false);
    expect(cell.hasAttribute('type')).toBe(false);
    expect(cell.getAttribute('data-job-order')).toBe('1003.20');
  });

  it("E04-S01 the trigger element's own ref gets the node, and the tooltip still opens and places itself from it", async () => {
    const ref = createRef<HTMLAnchorElement>();
    render(
      <Tooltip>
        <TooltipTrigger render={<a href="#order-1004" ref={ref} aria-label="1004.20" />} />
        <TooltipContent side="right">Late by 1 h</TooltipContent>
      </Tooltip>,
    );

    const link = screen.getByRole('link', { name: '1004.20' });
    expect(ref.current).toBe(link);
    act(() => link.focus());
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.getAttribute('data-side')).toBe('right');
  });

  it("E04-S01 an icon button's tooltip neither names nor describes it", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip>
        <TooltipTrigger render={<button type="button" aria-label="Settings" />} />
        <TooltipContent role="tooltip">Settings</TooltipContent>
      </Tooltip>,
    );

    await user.tab();
    await screen.findByRole('tooltip');
    const button = screen.getByRole('button', { name: 'Settings' });
    expect(button.hasAttribute('aria-describedby')).toBe(false);
    expect(button.hasAttribute('aria-labelledby')).toBe(false);
    expect(button.getAttribute('type')).toBe('button');
  });

  it('ADR0094 the open content has the tooltip role from UI SDK when its caller sets no role', async () => {
    const user = userEvent.setup();
    render(
      <Tooltip>
        <TooltipTrigger render={<button type="button" aria-label="Settings" />} />
        <TooltipContent>Settings</TooltipContent>
      </Tooltip>,
    );

    await user.tab();

    expect((await screen.findByRole('tooltip')).textContent).toBe('Settings');
  });

  it('E04-S01 a closed tooltip renders none of its content, so a hover card costs nothing until it opens', () => {
    render(<Cell />);

    expect(screen.queryByText('Late by 2 h')).toBeNull();
  });

  it("#884 the open tooltip sits in the body, outside the row its trigger is in, with its slot, side, alignment and the caller's class", async () => {
    render(<Cell />);
    act(() => screen.getByRole('link').focus());

    const tooltip = await screen.findByRole('tooltip');
    expect(document.querySelector('[data-row]')?.contains(tooltip)).toBe(false);
    expect(document.body.contains(tooltip)).toBe(true);
    expect(tooltip.getAttribute('data-slot')).toBe('tooltip-content');
    expect(tooltip.getAttribute('data-side')).toBe('bottom');
    expect(tooltip.getAttribute('data-align')).toBe('start');
    expect(tooltip.className.split(' ').at(-1)).toBe('caller');
  });

  it("E04-S02 a hidden tooltip never shows, as the sidebar's while it is expanded", async () => {
    const user = userEvent.setup();
    const hiddenChange = vi.fn();
    render(
      <>
        <Tooltip delay={0} onOpenChange={hiddenChange}>
          <TooltipTrigger>Orders</TooltipTrigger>
          <TooltipContent hidden>Orders hint</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger>Plants</TooltipTrigger>
          <TooltipContent>Plants hint</TooltipContent>
        </Tooltip>
      </>,
    );

    await user.tab();
    await user.hover(screen.getByRole('button', { name: 'Orders' }));
    await user.tab();

    expect((await screen.findByRole('tooltip')).textContent).toBe('Plants hint');
    expect(screen.queryByText('Orders hint')).toBeNull();
    expect(hiddenChange).not.toHaveBeenCalledWith(true);
  });

  it('E04-S02 an open tooltip closes when its content turns hidden, and stays closed when it shows again', async () => {
    const onOpenChange = vi.fn();
    function Collapsing() {
      const [hidden, setHidden] = useState(false);
      return (
        <>
          <Tooltip onOpenChange={onOpenChange}>
            <TooltipTrigger>Orders</TooltipTrigger>
            <TooltipContent hidden={hidden}>Orders hint</TooltipContent>
          </Tooltip>
          <button type="button" onClick={() => setHidden((value) => !value)}>
            Toggle
          </button>
        </>
      );
    }
    render(<Collapsing />);
    act(() => screen.getByRole('button', { name: 'Orders' }).focus());
    await screen.findByRole('tooltip');

    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }));

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(onOpenChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByRole('button', { name: 'Toggle' }));
    await act(async () => {});
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('E04-S01 a closed tooltip that never opened puts no tooltip element in the body, so a board of blocks costs nothing until one opens', async () => {
    render(<Cell />);

    expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    expect(document.body.querySelector('[popover]')).toBeNull();

    act(() => screen.getByRole('link').focus());
    expect((await screen.findByRole('tooltip')).textContent).toBe('Late by 2 h');
  });

  it("E04-S01 the trigger keeps a description its caller gives the trigger itself, as the sidebar's menu button passes it", async () => {
    render(
      <>
        <Tooltip>
          <TooltipTrigger aria-describedby="hint" aria-labelledby="name">
            Orders
          </TooltipTrigger>
          <TooltipContent>Open the orders</TooltipContent>
        </Tooltip>
        <SidebarProvider defaultOpen={false}>
          <SidebarMenuButton tooltip="Plants" aria-describedby="plants-hint">
            Plants
          </SidebarMenuButton>
        </SidebarProvider>
        <span id="hint">Hint</span>
        <span id="name">Orders</span>
        <span id="plants-hint">Plants hint</span>
      </>,
    );

    const orders = screen.getByRole('button', { name: 'Orders' });
    expect(orders.getAttribute('aria-describedby')).toBe('hint');
    expect(orders.getAttribute('aria-labelledby')).toBe('name');
    const plants = screen.getByRole('button', { name: 'Plants' });
    expect(plants.getAttribute('aria-describedby')).toBe('plants-hint');

    act(() => plants.focus());
    await screen.findByRole('tooltip');
    expect(plants.getAttribute('aria-describedby')).toBe('plants-hint');
  });

  it("E04-S01 the trigger keeps the data-slot its caller gives, so the sidebar's menu button behind a tooltip stays sidebar-menu-button, and has tooltip-trigger otherwise", () => {
    render(
      <>
        <Tooltip>
          <TooltipTrigger>Orders</TooltipTrigger>
          <TooltipContent>Open the orders</TooltipContent>
        </Tooltip>
        <SidebarProvider defaultOpen={false}>
          <SidebarMenuButton tooltip="Plants">Plants</SidebarMenuButton>
        </SidebarProvider>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Orders' }).getAttribute('data-slot')).toBe(
      'tooltip-trigger',
    );
    expect(screen.getByRole('button', { name: 'Plants' }).getAttribute('data-slot')).toBe(
      'sidebar-menu-button',
    );
  });

  it("E04-S01 a controlled tooltip that its caller closes keeps its content until the close's exit ends", async () => {
    const contentAtComplete: boolean[] = [];
    const onOpenChangeComplete = vi.fn((open: boolean) => {
      if (!open) contentAtComplete.push(screen.queryByText('Open the orders') !== null);
    });
    function Controlled({ open }: { open: boolean }) {
      return (
        <Tooltip open={open} onOpenChangeComplete={onOpenChangeComplete}>
          <TooltipTrigger>Orders</TooltipTrigger>
          <TooltipContent>Open the orders</TooltipContent>
        </Tooltip>
      );
    }
    const { rerender } = render(<Controlled open={false} />);
    rerender(<Controlled open />);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Open the orders');

    rerender(<Controlled open={false} />);

    await waitFor(() => expect(onOpenChangeComplete).toHaveBeenLastCalledWith(false));
    expect(contentAtComplete).toEqual([true]);
    await waitFor(() => expect(screen.queryByText('Open the orders')).toBeNull());
  });

  it('E04-S01 one keyboard focus opens the tooltip with one open change', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Tooltip onOpenChange={onOpenChange}>
        <TooltipTrigger>Orders</TooltipTrigger>
        <TooltipContent>Open the orders</TooltipContent>
      </Tooltip>,
    );

    await user.tab();
    await screen.findByRole('tooltip');
    await act(async () => {});

    expect(onOpenChange.mock.calls).toEqual([[true]]);
  });

  it('E04-S01 after Escape closes the tooltip, focus that reaches the trigger again opens nothing until the pointer leaves the trigger, as with Base UI', async () => {
    const user = userEvent.setup();
    render(<Cell />);
    const cell = screen.getByRole('link');
    act(() => cell.focus());
    await screen.findByRole('tooltip');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

    fireEvent.focus(cell);
    await act(async () => {});
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseLeave(cell);
    fireEvent.pointerLeave(cell);
    fireEvent.focus(cell);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Late by 2 h');
  });

  it('E04-S01 after a press on the trigger closes the tooltip, focus returned to the trigger (as a menu returns it) opens nothing until the pointer leaves, as with Base UI', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Tooltip delay={0}>
          <TooltipTrigger>Plan</TooltipTrigger>
          <TooltipContent>Planning</TooltipContent>
        </Tooltip>
        <button type="button">Menu item</button>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Plan' });
    await user.hover(trigger);
    await screen.findByRole('tooltip');
    act(() => screen.getByRole('button', { name: 'Menu item' }).focus());

    fireEvent.click(trigger);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    act(() => trigger.focus());
    await act(async () => {});
    expect(screen.queryByRole('tooltip')).toBeNull();

    act(() => screen.getByRole('button', { name: 'Menu item' }).focus());
    await user.unhover(trigger);
    act(() => trigger.focus());
    expect((await screen.findByRole('tooltip')).textContent).toBe('Planning');
  });

  it('E04-S01 a trigger that kept focus while the window lost it opens nothing when the window comes back, as with Base UI', async () => {
    const user = userEvent.setup();
    render(<Cell />);
    const cell = screen.getByRole('link');
    act(() => cell.focus());
    await screen.findByRole('tooltip');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    fireEvent.mouseLeave(cell);
    fireEvent.pointerLeave(cell);

    fireEvent.blur(cell);
    fireEvent.blur(window);
    fireEvent.focus(cell);
    await act(async () => {});
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseLeave(cell);
    fireEvent.pointerLeave(cell);
    fireEvent.focus(cell);
    expect((await screen.findByRole('tooltip')).textContent).toBe('Late by 2 h');
  });

  it("E04-S01 a provider's delay opens its tooltips on hover without the default wait", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger>Orders</TooltipTrigger>
          <TooltipContent>Open the orders</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );

    await user.hover(screen.getByRole('button', { name: 'Orders' }));

    expect(await screen.findByRole('tooltip', {}, { timeout: 200 })).toBeDefined();
  });
});
