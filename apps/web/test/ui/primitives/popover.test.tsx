// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '../../../src/ui/primitives/popover.tsx';

afterEach(cleanup);

// The board's cluster (D3 IN27): a controlled, modal popover whose trigger is the cluster cell, a
// div that names itself and says it opens a dialog, inside the board's key handler.
function Cluster({
  onBoardKey,
  cellRef,
}: {
  onBoardKey?: (event: React.KeyboardEvent) => void;
  cellRef?: React.Ref<HTMLDivElement>;
}) {
  const [open, setOpen] = useState(false);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the board's key handler around its cells.
    <div data-row="" onKeyDown={onBoardKey}>
      <button type="button">Before</button>
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger
          nativeButton={false}
          render={
            // biome-ignore lint/a11y/useSemanticElements: the board's cell is a div, as in board-cluster.tsx.
            <div
              ref={cellRef}
              role="button"
              tabIndex={0}
              aria-label="2 jobs, 1 late"
              aria-haspopup="dialog"
              data-cluster="1003.10 1002.10"
            />
          }
        >
          <span aria-hidden>2</span>
        </PopoverTrigger>
        <PopoverContent align="start" className="caller">
          <PopoverHeader>
            <PopoverTitle>2 jobs on CNC 1</PopoverTitle>
            <PopoverDescription>Wed 4 Nov</PopoverDescription>
          </PopoverHeader>
          <button type="button" onClick={() => setOpen(false)}>
            1003.10 Gear blank 32
          </button>
          <button type="button">1002.10 Housing P</button>
        </PopoverContent>
      </Popover>
      <button type="button">After</button>
    </div>
  );
}

const cell = () => screen.getByRole('button', { name: '2 jobs, 1 late' });

describe('Popover', () => {
  it('passes open state to a rendered trigger', async () => {
    render(
      <Popover>
        <PopoverTrigger
          render={(props, state) => (
            <button type="button" {...props}>
              {state.open ? 'Close filters' : 'Filters'}
            </button>
          )}
        />
        <PopoverContent>
          <PopoverTitle>Filter orders</PopoverTitle>
        </PopoverContent>
      </Popover>,
    );
    await userEvent.setup().click(screen.getByRole('button'));
    expect(screen.getByRole('button').textContent).toBe('Close filters');
  });
  it('opens a rendered button without submitting its form', async () => {
    const submit = vi.fn((event: React.SyntheticEvent) => event.preventDefault());
    render(
      <form onSubmit={submit}>
        <Popover>
          <PopoverTrigger render={<button type={undefined} />}>Filters</PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Filter orders</PopoverTitle>
          </PopoverContent>
        </Popover>
      </form>,
    );
    await userEvent.setup().click(screen.getByRole('button'));
    expect(submit).not.toHaveBeenCalled();
  });

  it('IN27 Enter on the trigger opens a dialog named by its title and described, with focus on its first button and the trigger expanded', async () => {
    const user = userEvent.setup();
    render(<Cluster />);
    act(() => cell().focus());

    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: '2 jobs on CNC 1' });
    expect(dialog.getAttribute('aria-describedby')).toBe(
      screen.getByText('Wed 4 Nov').getAttribute('id'),
    );
    expect(dialog.getAttribute('data-slot')).toBe('popover-content');
    expect(screen.getByRole('heading', { level: 2, name: '2 jobs on CNC 1' })).toBeDefined();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: /^1003\.10/ })),
    );
    expect(cell().getAttribute('aria-expanded')).toBe('true');
    expect(cell().getAttribute('aria-controls')).toBe(dialog.id);
    expect(cell().getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('IN27 Space on the trigger opens the popover too', async () => {
    const user = userEvent.setup();
    render(<Cluster />);
    act(() => cell().focus());

    await user.keyboard(' ');

    expect(await screen.findByRole('dialog')).toBeDefined();
  });

  it("IN27 Escape closes the popover, returns focus to the trigger and goes no further than the popover, so the board's Escape stack waits", async () => {
    const user = userEvent.setup();
    const boardEscapes = vi.fn();
    render(<Cluster onBoardKey={(event) => event.key === 'Escape' && boardEscapes()} />);
    act(() => cell().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(cell());
    expect(cell().getAttribute('aria-expanded')).toBe('false');
    expect(boardEscapes).not.toHaveBeenCalled();
  });

  it('IN27 a modal popover keeps Tab inside it', async () => {
    const user = userEvent.setup();
    render(<Cluster />);
    act(() => cell().focus());
    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));

    await user.tab();
    await user.tab();
    await user.tab();

    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('IN27 a click toggles the popover, and a press outside closes it', async () => {
    const user = userEvent.setup();
    render(<Cluster />);

    await user.click(cell());
    expect(await screen.findByRole('dialog')).toBeDefined();
    await user.click(document.body);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(cell());
    await screen.findByRole('dialog');
    await user.click(cell());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('IN27 a button inside that closes the controlled popover returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<Cluster />);
    act(() => cell().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');

    await user.click(screen.getByRole('button', { name: /^1003\.10/ }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(cell()));
  });

  it("IN27 the closed popover renders none of its content, and the open one sits in the body, outside the trigger's row, with the caller's class", async () => {
    const user = userEvent.setup();
    render(<Cluster />);
    expect(screen.queryByText('1002.10 Housing P')).toBeNull();

    await user.click(cell());

    const dialog = await screen.findByRole('dialog');
    expect(document.querySelector('[data-row]')?.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(dialog.getAttribute('data-side')).toBe('bottom');
    expect(dialog.getAttribute('data-align')).toBe('start');
    expect(dialog.className.split(' ').at(-1)).toBe('caller');
  });

  it("IN27 the trigger keeps its caller's element, role, name, data attributes and ref, with no button type on a div", () => {
    const ref = createRef<HTMLDivElement>();
    render(<Cluster cellRef={ref} />);

    const trigger = cell();
    expect(trigger.tagName).toBe('DIV');
    expect(trigger.getAttribute('data-cluster')).toBe('1003.10 1002.10');
    expect(trigger.hasAttribute('type')).toBe(false);
    expect(trigger.getAttribute('tabindex')).toBe('0');
    expect(ref.current).toBe(trigger);
  });

  it('IN27 a trigger element that is no native button gets the button role and a tab stop under its own, as with Base UI, and Enter and Space on keydown open it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Popover>
          <PopoverTrigger nativeButton={false} render={<div />}>
            Plain cell
          </PopoverTrigger>
          <PopoverContent>
            <PopoverTitle>Plain</PopoverTitle>
          </PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger
            nativeButton={false}
            // biome-ignore lint/a11y/useSemanticElements: the board's cell is a div, as in board-cluster.tsx.
            render={<div role="gridcell" tabIndex={-1} aria-label="Grid cell" />}
          />
          <PopoverContent>
            <PopoverTitle>Grid</PopoverTitle>
          </PopoverContent>
        </Popover>
      </>,
    );

    const plain = screen.getByRole('button', { name: 'Plain cell' });
    expect(plain.getAttribute('tabindex')).toBe('0');
    const grid = screen.getByRole('gridcell', { name: 'Grid cell' });
    expect(grid.getAttribute('tabindex')).toBe('-1');

    act(() => plain.focus());
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Plain' })).toBeDefined();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    act(() => grid.focus());
    await user.keyboard('[Space>]');
    expect(await screen.findByRole('dialog', { name: 'Grid' })).toBeDefined();
    await user.keyboard('[/Space]');
  });

  it('IN27 a native button trigger gets no extra role or tab stop', () => {
    render(
      <Popover>
        <PopoverTrigger>Filters</PopoverTrigger>
        <PopoverContent>Filters</PopoverContent>
      </Popover>,
    );

    const trigger = screen.getByRole('button', { name: 'Filters' });
    expect(trigger.hasAttribute('role')).toBe(false);
    expect(trigger.hasAttribute('tabindex')).toBe(false);
  });
});
