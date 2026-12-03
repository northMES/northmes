// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../../src/ui/primitives/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../src/ui/primitives/dropdown-menu.tsx';

afterEach(cleanup);

describe('Button', () => {
  it('E04-S01 a button is named by its text and runs its action on Enter and on Space', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save article</Button>);

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save article' }));
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('E04-S01 a loading button keeps focus and its name, reports busy and disabled, and ignores activation', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Save article</Button>);
    await user.tab();

    rerender(
      <Button onClick={onClick} loading>
        Save article
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save article' });
    await user.keyboard('{Enter}');
    await user.click(button);

    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('E04-S01 a disabled button is skipped by Tab', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button disabled>Previous</Button>
        <Button>Next</Button>
      </>,
    );

    await user.tab();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Next' }));
  });

  it('E04-S01 a button is type button by default, so it submits no form, and type submit submits it', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form aria-label="Order" onSubmit={onSubmit}>
        <Button variant="outline">Add line</Button>
        <Button type="submit">Save order</Button>
      </form>,
    );

    const add = screen.getByRole('button', { name: 'Add line' });
    expect(add.getAttribute('type')).toBe('button');
    await user.click(add);
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Save order' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('E04-S01 a button carries its slot, variant and the classes of its variant and size, with the caller class merged last', () => {
    render(
      <Button variant="ghost" size="icon" className="ml-auto">
        Close
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Close' });
    expect(button.getAttribute('data-slot')).toBe('button');
    expect(button.getAttribute('data-variant')).toBe('ghost');
    const classes = button.className.split(' ');
    expect(classes).toContain('hover:bg-accent');
    expect(classes).toContain('size-(--nm-control-height)');
    expect(classes.at(-1)).toBe('ml-auto');
  });

  it('E04-S01 a click handler that returns a promise leaves the button as it was, neither busy nor disabled, and a second click runs it again', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn(() => new Promise<void>(() => undefined));
    render(<Button onClick={onClick}>Copy</Button>);

    const button = screen.getByRole('button', { name: 'Copy' });
    await user.click(button);
    await user.click(button);

    expect(onClick).toHaveBeenCalledTimes(2);
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(button.hasAttribute('data-pending')).toBe(false);
  });

  it('E04-S01 a disabled button carries the disabled attribute its classes key on and ignores a click', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Remove
      </Button>,
    );

    const button = screen.getByRole('button', { name: 'Remove' });
    expect(button.hasAttribute('disabled')).toBe(true);
    await user.click(button);

    expect(onClick).not.toHaveBeenCalled();
  });

  it('E04-S01 a loading button shows its spinner', () => {
    render(<Button loading>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.querySelector('svg.animate-spin')).not.toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('E04-S01 a ref reaches the button element, as the board fields editor and the translations focus it', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>Add field</Button>);

    expect(ref.current).toBe(screen.getByRole('button', { name: 'Add field' }));
  });

  it('E04-S01 a button rendered as a link stays a link with its href and the button classes', () => {
    render(
      <Button variant="link" render={<a href="#orders" />}>
        Orders
      </Button>,
    );

    const link = screen.getByRole('link', { name: 'Orders' });
    expect(link.getAttribute('href')).toBe('#orders');
    expect(link.getAttribute('data-slot')).toBe('button');
    expect(link.className.split(' ')).toContain('underline-offset-4');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('E04-S01 a button a menu trigger renders keeps the trigger name, popup state and the click that opens the menu', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" />}>Columns</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Due date</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    const trigger = screen.getByRole('button', { name: 'Columns' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('data-variant')).toBe('outline');
    await user.click(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(await screen.findByRole('menuitem', { name: 'Due date' })).toBeDefined();
  });

  it('E04-S01 an error a click handler throws reaches the window error event, as it did when the button left the handler alone', async () => {
    const user = userEvent.setup();
    const failure = new Error('Order 4711 could not be released');
    const seen: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      seen.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      render(
        <Button
          onClick={() => {
            throw failure;
          }}
        >
          Release
        </Button>,
      );

      await user.click(screen.getByRole('button', { name: 'Release' }));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(seen).toContain(failure);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it("E04-S01 an error a click handler throws goes to the browser's reportError where the browser has one", async () => {
    const user = userEvent.setup();
    const failure = new Error('Order 4711 could not be released');
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    try {
      render(
        <Button
          onClick={() => {
            throw failure;
          }}
        >
          Release
        </Button>,
      );

      await user.click(screen.getByRole('button', { name: 'Release' }));

      expect(reportError).toHaveBeenCalledWith(failure);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
