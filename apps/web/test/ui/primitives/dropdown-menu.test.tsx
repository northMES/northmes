// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../../../src/ui/primitives/dropdown-menu.tsx';
import { Sheet, SheetContent, SheetTitle } from '../../../src/ui/primitives/sheet.tsx';

afterEach(cleanup);

// A row's actions menu, as the list screens build it: a named icon button, a named menu and three
// actions, inside a toolbar whose own key handler hears what the menu lets through.
function Actions({
  onToolbarKey,
  onEdit = () => {},
  onOpenChangeComplete,
  triggerRef,
  firstRef,
}: {
  onToolbarKey?: (event: React.KeyboardEvent) => void;
  onEdit?: () => void;
  onOpenChangeComplete?: (open: boolean) => void;
  triggerRef?: React.Ref<HTMLButtonElement>;
  firstRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the screen's key handler around its toolbar.
    <div data-testid="toolbar" onKeyDown={onToolbarKey}>
      <DropdownMenu onOpenChangeComplete={onOpenChangeComplete}>
        <DropdownMenuTrigger
          render={
            <button
              ref={triggerRef}
              type="button"
              id="row-actions"
              aria-label="Actions for 4711"
              className="data-popup-open:bg-accent"
            />
          }
        />
        <DropdownMenuContent align="end" aria-label="Actions for 4711">
          <DropdownMenuItem ref={firstRef} onClick={onEdit}>
            Edit order
          </DropdownMenuItem>
          <DropdownMenuItem disabled>Duplicate order</DropdownMenuItem>
          <DropdownMenuItem variant="destructive">
            Remove order
            <DropdownMenuShortcut>Del</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const trigger = () => screen.getByRole('button', { name: 'Actions for 4711' });

async function openWith(key: string) {
  const user = userEvent.setup();
  render(<Actions />);
  act(() => trigger().focus());
  await user.keyboard(key);
  const menu = await screen.findByRole('menu', { name: 'Actions for 4711' });
  return { user, menu };
}

const item = (name: string | RegExp) => screen.getByRole('menuitem', { name });

describe('DropdownMenu', () => {
  it('E04-S02 Enter on the trigger opens the menu with focus on its first item, and each kind of item has its role and state', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Profile</DropdownMenuItem>
          <DropdownMenuCheckboxItem checked>Compact rows</DropdownMenuCheckboxItem>
          <DropdownMenuRadioGroup value="light">
            <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Language</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Svenska</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    screen.getByRole('button', { name: 'Account' }).focus();
    await user.keyboard('{Enter}');

    const menu = await screen.findByRole('menu');
    const profile = within(menu).getByRole('menuitem', { name: 'Profile' });
    await waitFor(() => expect(document.activeElement).toBe(profile));
    expect(
      within(menu)
        .getByRole('menuitemcheckbox', { name: 'Compact rows' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Light' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(menu).getByRole('menuitem', { name: 'Language' }).getAttribute('aria-haspopup'),
    ).toBe('menu');
  });

  it('E04-S02 the trigger says it opens a menu, and while the menu is open it is expanded, controls the menu and carries data-popup-open', async () => {
    const { menu } = await openWith('{Enter}');

    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(trigger().getAttribute('aria-controls')).toBe(menu.id);
    expect(trigger().hasAttribute('data-popup-open')).toBe(true);
    expect(trigger().getAttribute('data-slot')).toBe('dropdown-menu-trigger');
    expect(trigger().id).toBe('row-actions');
    expect(menu.getAttribute('data-slot')).toBe('dropdown-menu-content');
  });

  it("E04-S02 the trigger's own element keeps its ref", () => {
    const triggerRef = createRef<HTMLButtonElement>();
    render(<Actions triggerRef={triggerRef} />);

    expect(triggerRef.current).toBe(trigger());
  });

  it('E04-S02 Space and ArrowDown open the menu on its first item, ArrowUp on its last', async () => {
    const space = await openWith(' ');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));
    cleanup();

    await openWith('{ArrowDown}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));
    cleanup();

    await openWith('{ArrowUp}');
    await waitFor(() => expect(document.activeElement).toBe(item(/^Remove order/)));
    expect(space.menu).toBeDefined();
  });

  it('E04-S02 the arrow keys move through every item, a disabled one included, and wrap; Home and End go to the ends', async () => {
    const { user } = await openWith('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(item('Duplicate order'));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(item(/^Remove order/));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(item('Edit order'));
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(item(/^Remove order/));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(item('Edit order'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(item(/^Remove order/));
  });

  it('E04-S02 typing a letter moves to the next item that starts with it', async () => {
    const { user } = await openWith('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.keyboard('r');

    expect(document.activeElement).toBe(item(/^Remove order/));
  });

  it('E04-S02 a disabled item says so and does not run', async () => {
    const { user } = await openWith('{Enter}');
    const duplicate = item('Duplicate order');

    expect(duplicate.getAttribute('aria-disabled')).toBe('true');
    expect(duplicate.hasAttribute('data-disabled')).toBe(true);
    await user.click(duplicate);

    expect(screen.getByRole('menu')).toBeDefined();
  });

  it("E04-S02 an item's variant, inset and shortcut keep their data attributes", async () => {
    await openWith('{Enter}');

    const remove = item(/^Remove order/);
    expect(remove.getAttribute('data-slot')).toBe('dropdown-menu-item');
    expect(remove.getAttribute('data-variant')).toBe('destructive');
    expect(within(remove).getByText('Del').getAttribute('data-slot')).toBe(
      'dropdown-menu-shortcut',
    );
  });

  it("E04-S02 Enter on an item runs its onClick, closes the menu and returns focus to the trigger; the item's ref gets its node", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const firstRef = createRef<HTMLDivElement>();
    render(<Actions onEdit={onEdit} firstRef={firstRef} />);
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));
    expect(firstRef.current).toBe(item('Edit order'));

    await user.keyboard('{Enter}');

    expect(onEdit).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().hasAttribute('data-popup-open')).toBe(false);
  });

  it('E04-S02 a click on the trigger opens the menu with focus on the menu itself, and ArrowDown goes to its first item', async () => {
    const user = userEvent.setup();
    render(<Actions />);

    await user.click(trigger());

    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(document.activeElement).toBe(menu));
    expect(menu.querySelector('[data-highlighted]')).toBeNull();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(item('Edit order'));
  });

  it('E04-S02 a click on an item runs its onClick and closes the menu', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    render(<Actions onEdit={onEdit} />);
    await user.click(trigger());
    await screen.findByRole('menu');

    await user.click(item('Edit order'));

    expect(onEdit).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it("E04-S02 Escape closes the menu, returns focus to the trigger and goes no further, so a screen's Escape stack waits", async () => {
    const toolbarEscapes = vi.fn();
    const user = userEvent.setup();
    render(<Actions onToolbarKey={(event) => event.key === 'Escape' && toolbarEscapes()} />);
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
    expect(toolbarEscapes).not.toHaveBeenCalled();
  });

  it('E04-S02 Tab closes the menu', async () => {
    const { user } = await openWith('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('E04-S02 a press outside closes the menu, and a second press on the trigger closes it too', async () => {
    const user = userEvent.setup();
    render(<Actions />);

    await user.click(trigger());
    await screen.findByRole('menu');
    await user.click(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    await user.click(trigger());
    await screen.findByRole('menu');
    await user.click(trigger());
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('E04-S02 the menu renders in the body, outside the toolbar that holds its trigger', async () => {
    const { menu } = await openWith('{Enter}');

    expect(screen.getByTestId('toolbar').contains(menu)).toBe(false);
    expect(document.body.contains(menu)).toBe(true);
  });

  it('E04-S02 onOpenChangeComplete hears the open, so a caller can move focus to an item of its choice', async () => {
    const user = userEvent.setup();
    const firstRef = createRef<HTMLDivElement>();
    render(
      <Actions
        firstRef={firstRef}
        onOpenChangeComplete={(open) => {
          if (open) firstRef.current?.focus();
        }}
      />,
    );

    await user.click(trigger());

    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));
  });

  it('E04-S02 an item renders as the link its render gives, as a menu item that keeps its href', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Go to</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem render={<a href="#gantt" />}>Open on Gantt</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole('button', { name: 'Go to' }));

    const link = await screen.findByRole('menuitem', { name: 'Open on Gantt' });
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('#gantt');
    expect(link.getAttribute('data-slot')).toBe('dropdown-menu-item');
  });

  it('E04-S02 a group is named by its label, and a separator is a separator', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>View</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Options</DropdownMenuLabel>
            <DropdownMenuItem>Refresh</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem>Reset</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole('button', { name: 'View' }));

    const group = await screen.findByRole('group', { name: 'Options' });
    expect(group.getAttribute('data-slot')).toBe('dropdown-menu-group');
    expect(within(group).getByRole('menuitem', { name: 'Refresh' })).toBeDefined();
    expect(screen.getByRole('separator').getAttribute('data-slot')).toBe('dropdown-menu-separator');
  });

  it('E04-S02 a checkbox item that keeps the menu open toggles through onCheckedChange', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    function View() {
      const [workload, setWorkload] = useState(false);
      return (
        <DropdownMenu>
          <DropdownMenuTrigger>View</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuCheckboxItem
              checked={workload}
              closeOnClick={false}
              onCheckedChange={(next: boolean) => {
                onCheckedChange(next);
                setWorkload(next);
              }}
            >
              Workload
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<View />);
    await user.click(screen.getByRole('button', { name: 'View' }));
    const workload = await screen.findByRole('menuitemcheckbox', { name: 'Workload' });
    expect(workload.getAttribute('aria-checked')).toBe('false');

    await user.click(workload);

    expect(onCheckedChange).toHaveBeenCalledWith(true);
    expect(workload.getAttribute('aria-checked')).toBe('true');
    expect(workload.getAttribute('data-slot')).toBe('dropdown-menu-checkbox-item');
    expect(screen.getByRole('menu')).toBeDefined();
  });

  it('E04-S02 a disabled checkbox item does not toggle', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Columns</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem checked disabled onCheckedChange={onCheckedChange}>
            Order
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await user.click(screen.getByRole('button', { name: 'Columns' }));

    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Order' }));

    expect(onCheckedChange).not.toHaveBeenCalled();
  });

  it('E04-S02 a radio group reports the chosen value; an item with closeOnClick closes the menu, one without keeps it open', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    function Theme({ closeOnClick }: { closeOnClick?: boolean }) {
      const [theme, setTheme] = useState<'light' | 'dark'>('light');
      return (
        <DropdownMenu>
          <DropdownMenuTrigger>Theme</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value: 'light' | 'dark') => {
                onValueChange(value);
                setTheme(value);
              }}
            >
              <DropdownMenuRadioItem value="light" closeOnClick={closeOnClick}>
                Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark" closeOnClick={closeOnClick}>
                Dark
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<Theme />);
    await user.click(screen.getByRole('button', { name: 'Theme' }));
    const dark = await screen.findByRole('menuitemradio', { name: 'Dark' });

    await user.click(dark);

    expect(onValueChange).toHaveBeenCalledWith('dark');
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(dark.getAttribute('data-slot')).toBe('dropdown-menu-radio-item');
    expect(screen.getByRole('menu')).toBeDefined();
    cleanup();

    render(<Theme closeOnClick />);
    await user.click(screen.getByRole('button', { name: 'Theme' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Dark' }));

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('E04-S02 ArrowRight opens a submenu on its first item, and ArrowLeft closes it with focus back on its trigger', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Account</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Language</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem>Svenska</DropdownMenuItem>
              <DropdownMenuItem>English</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    act(() => screen.getByRole('button', { name: 'Account' }).focus());
    await user.keyboard('{Enter}');
    const language = await screen.findByRole('menuitem', { name: 'Language' });
    await waitFor(() => expect(document.activeElement).toBe(language));

    await user.keyboard('{ArrowRight}');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Svenska' })),
    );
    expect(language.getAttribute('aria-expanded')).toBe('true');

    await user.keyboard('{ArrowLeft}');
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: 'Svenska' })).toBeNull());
    expect(document.activeElement).toBe(language);
  });

  it('E04-S02 a controlled menu without a trigger opens at its anchor with focus on the menu, and its finalFocus decides where focus goes after', async () => {
    const user = userEvent.setup();
    function Block({ toAnchor }: { toAnchor: boolean }) {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" ref={setAnchor} onClick={() => setOpen(true)}>
            Block 4711
          </button>
          <DropdownMenu open={open} onOpenChange={(next) => setOpen(next)}>
            <DropdownMenuContent
              anchor={anchor}
              aria-label="Actions for 4711"
              finalFocus={() => (toAnchor ? (anchor ?? false) : false)}
            >
              <DropdownMenuItem onClick={() => setOpen(false)}>Move</DropdownMenuItem>
              <DropdownMenuItem>Open order</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      );
    }
    render(<Block toAnchor />);
    const block = screen.getByRole('button', { name: 'Block 4711' });
    act(() => block.focus());
    await user.keyboard('{Enter}');

    const menu = await screen.findByRole('menu', { name: 'Actions for 4711' });
    await waitFor(() => expect(document.activeElement).toBe(menu));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Move' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(block));
    cleanup();

    render(<Block toAnchor={false} />);
    act(() => screen.getByRole('button', { name: 'Block 4711' }).focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('menu')));
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Block 4711' }));
  });

  it("E04-S02 an error an item's onClick throws reaches the window error event", async () => {
    const user = userEvent.setup();
    const failure = new Error('Order 4711 could not be removed');
    const seen: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      seen.push(event.error);
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      render(
        <Actions
          onEdit={() => {
            throw failure;
          }}
        />,
      );
      await user.click(trigger());
      await screen.findByRole('menu');

      await user.click(item('Edit order'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(seen).toContain(failure);
    } finally {
      window.removeEventListener('error', onError);
    }
  });

  it('E04-S02 a menu inside a sheet opens, runs its item, and Escape closes the menu and leaves the sheet open', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Job order 4711</SheetTitle>
          <Actions onEdit={onEdit} />
        </SheetContent>
      </Sheet>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Job order 4711' });

    await user.click(trigger());
    const menu = await screen.findByRole('menu');
    await waitFor(() => expect(document.activeElement).toBe(menu));
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(item('Edit order'));
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
    expect(screen.getByRole('dialog', { name: 'Job order 4711' })).toBe(sheet);

    await user.click(trigger());
    await screen.findByRole('menu');
    await user.click(item('Edit order'));
    expect(onEdit).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Job order 4711' })).toBe(sheet);
  });
});
