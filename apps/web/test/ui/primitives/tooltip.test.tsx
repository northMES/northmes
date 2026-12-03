// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
        <TooltipContent role="tooltip" side="bottom" align="start" className="max-w-none">
          <span>Late by 2 h</span>
        </TooltipContent>
      </Tooltip>
      <span id="facts">Late</span>
    </div>
  );
}

describe('Tooltip', () => {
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

  it('E04-S01 a closed tooltip renders none of its content, so a hover card costs nothing until it opens', () => {
    render(<Cell />);

    expect(screen.queryByText('Late by 2 h')).toBeNull();
  });

  it('#884 the open tooltip sits in the body, outside the row its trigger is in, with its slot, side, alignment and classes', async () => {
    render(<Cell />);
    act(() => screen.getByRole('link').focus());

    const tooltip = await screen.findByRole('tooltip');
    expect(document.querySelector('[data-row]')?.contains(tooltip)).toBe(false);
    expect(document.body.contains(tooltip)).toBe(true);
    expect(tooltip.getAttribute('data-slot')).toBe('tooltip-content');
    expect(tooltip.getAttribute('data-side')).toBe('bottom');
    expect(tooltip.getAttribute('data-align')).toBe('start');
    expect(tooltip.className.split(' ').at(-1)).toBe('max-w-none');
  });

  it("E04-S02 a hidden tooltip never shows, as the sidebar's while it is expanded", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip>
        <TooltipTrigger>Orders</TooltipTrigger>
        <TooltipContent hidden>Orders</TooltipContent>
      </Tooltip>,
    );

    await user.tab();
    await user.hover(screen.getByRole('button', { name: 'Orders' }));
    await new Promise((resolve) => setTimeout(resolve, 700));

    expect(screen.queryByRole('tooltip')).toBeNull();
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
