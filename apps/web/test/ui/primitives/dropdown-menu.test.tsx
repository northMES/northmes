// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef, useRef, useState } from 'react';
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
  onDuplicate,
  onOpenChangeComplete,
  triggerRef,
  firstRef,
}: {
  onToolbarKey?: (event: React.KeyboardEvent) => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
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
          <DropdownMenuItem disabled onClick={onDuplicate}>
            Duplicate order
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" inset>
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

// A mouse press as a browser dispatches it: a pointerdown whose default is prevented skips the mouse
// events, and the click still follows, with detail 1 as a pointer's click has. user-event leaves
// that click out.
function pressAsABrowserDoes(target: HTMLElement) {
  const pointer = { pointerType: 'mouse', pointerId: 1, isPrimary: true, button: 0 };
  act(() => {
    const unprevented = fireEvent.pointerDown(target, pointer);
    if (unprevented) fireEvent.mouseDown(target, { button: 0 });
    fireEvent.pointerUp(target, pointer);
    if (unprevented) fireEvent.mouseUp(target, { button: 0 });
    fireEvent.click(target, { button: 0, detail: 1 });
  });
}

// A tap as a browser dispatches it: pointerdown and pointerup with the touch pointer type, then the
// click, which is where UI SDK handles a touch's outside press.
function tapAsABrowserDoes(target: HTMLElement) {
  const pointer = { pointerType: 'touch', pointerId: 2, isPrimary: true, button: 0 };
  act(() => {
    fireEvent.pointerDown(target, pointer);
    fireEvent.pointerUp(target, pointer);
    fireEvent.click(target, { button: 0, detail: 1 });
  });
}

describe('DropdownMenu', () => {
  it('passes open state to the trigger render function', async () => {
    render(
      <DropdownMenu>
        <DropdownMenuTrigger
          render={(props, state) => (
            <button type="button" {...props}>
              {state.open ? 'Close actions' : 'Open actions'}
            </button>
          )}
        />
        <DropdownMenuContent>
          <DropdownMenuItem>Edit</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Open actions' }));
    expect(screen.getByRole('button').textContent).toBe('Close actions');
  });

  it('releases the content callback ref when the menu unmounts', async () => {
    const dispose = vi.fn();
    const { unmount } = render(
      <DropdownMenu defaultOpen>
        <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
        <DropdownMenuContent ref={(node) => (node ? dispose : undefined)}>
          <DropdownMenuItem>Edit</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await screen.findByRole('menu');
    dispose.mockClear();
    unmount();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('locks page scroll only while a modal menu is open', async () => {
    const user = userEvent.setup();
    const root = document.documentElement;
    const previous = root.style.overflow;
    render(<Actions />);
    await user.click(trigger());
    await screen.findByRole('menu');
    expect(root.style.overflow).toBe('hidden');
    await user.keyboard('{Escape}');
    expect(root.style.overflow).toBe(previous);
  });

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
    await openWith(' ');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));
    cleanup();

    await openWith('{ArrowDown}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));
    cleanup();

    await openWith('{ArrowUp}');
    await waitFor(() => expect(document.activeElement).toBe(item(/^Remove order/)));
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

  it('E04-S02 a disabled item says so and does not run, by a click or by Enter', async () => {
    const user = userEvent.setup();
    const onDuplicate = vi.fn();
    render(<Actions onDuplicate={onDuplicate} />);
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    const duplicate = item('Duplicate order');

    expect(duplicate.getAttribute('aria-disabled')).toBe('true');
    expect(duplicate.hasAttribute('data-disabled')).toBe(true);
    await user.click(duplicate);
    act(() => duplicate.focus());
    await user.keyboard('{Enter}');

    expect(onDuplicate).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeDefined();
  });

  it("E04-S02 an item's variant, inset and shortcut keep their data attributes", async () => {
    await openWith('{Enter}');

    const remove = item(/^Remove order/);
    expect(remove.getAttribute('data-slot')).toBe('dropdown-menu-item');
    expect(remove.getAttribute('data-variant')).toBe('destructive');
    expect(remove.hasAttribute('data-inset')).toBe(true);
    expect(item('Edit order').hasAttribute('data-inset')).toBe(false);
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

  it('E04-S02 Tab closes the menu and moves focus to the control after the trigger, Shift+Tab to the control before it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Before</button>
        <Actions />
        <button type="button">After</button>
      </>,
    );
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));

    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.tab({ shift: true });

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Before' }));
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

  it("E04-S02 a second label in a group, as the Gantt row menu's reasons, keeps the label's look and takes no id of the first, which names the group", async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Order 4711</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Order actions</DropdownMenuLabel>
            <DropdownMenuItem disabled>Move all later by</DropdownMenuItem>
            <DropdownMenuLabel className="pt-0">Waits for the plan server</DropdownMenuLabel>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole('button', { name: 'Order 4711' }));

    const group = await screen.findByRole('group', { name: 'Order actions' });
    const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
    expect(ids.length).toBe(new Set(ids).size);
    const reason = within(group).getByText('Waits for the plan server');
    expect(reason.getAttribute('data-slot')).toBe('dropdown-menu-label');
    expect(reason.className).toContain('text-muted-foreground');
    expect(reason.className).toContain('pt-0');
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
    const onOpenChangeComplete = vi.fn();
    function Block({ toAnchor }: { toAnchor: boolean }) {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" ref={setAnchor} onClick={() => setOpen(true)}>
            Block 4711
          </button>
          <DropdownMenu
            open={open}
            onOpenChange={(next) => setOpen(next)}
            onOpenChangeComplete={onOpenChangeComplete}
          >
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

    onOpenChangeComplete.mockClear();
    render(<Block toAnchor={false} />);
    act(() => screen.getByRole('button', { name: 'Block 4711' }).focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('menu')));
    await user.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(onOpenChangeComplete).toHaveBeenLastCalledWith(false));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).not.toBe(screen.getByRole('button', { name: 'Block 4711' }));
  });

  it('E04-S02 Tab in a menu without a trigger closes it and moves focus to its final focus, or to its anchor when that answers none', async () => {
    const user = userEvent.setup();
    function Block({ toOther }: { toOther: boolean }) {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      const other = useRef<HTMLButtonElement>(null);
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" ref={setAnchor} onClick={() => setOpen(true)}>
            Block 4711
          </button>
          <button type="button" ref={other}>
            Block 4712
          </button>
          <DropdownMenu open={open} onOpenChange={(next) => setOpen(next)}>
            <DropdownMenuContent
              anchor={anchor}
              aria-label="Actions for 4711"
              finalFocus={() => (toOther ? other.current : false)}
            >
              <DropdownMenuItem>Move</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      );
    }
    render(<Block toOther />);
    act(() => screen.getByRole('button', { name: 'Block 4711' }).focus());
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu', { name: 'Actions for 4711' });
    await waitFor(() => expect(document.activeElement).toBe(menu));

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Block 4712' }));
    cleanup();

    render(<Block toOther={false} />);
    const block = screen.getByRole('button', { name: 'Block 4711' });
    act(() => block.focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('menu')));

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(block);
  });

  it.each([new Error('Order 4711 could not be removed'), Object.create(null)])(
    "E04-S02 an error an item's onClick throws reaches the window error event, and the menu stays open (%#)",
    async (failure) => {
      const user = userEvent.setup();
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
        expect(screen.getByRole('menu')).toBeDefined();
        expect(trigger().getAttribute('aria-expanded')).toBe('true');
      } finally {
        window.removeEventListener('error', onError);
      }
    },
  );

  it('E04-S02 a menu inside a sheet opens and runs its item; Escape and a press elsewhere in the sheet close the menu and leave the sheet open', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onSheetOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onSheetOpenChange}>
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
    expect(onSheetOpenChange).not.toHaveBeenCalled();

    await user.click(trigger());
    await screen.findByRole('menu');
    await user.click(screen.getByText('Job order 4711'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();

    await user.click(trigger());
    await screen.findByRole('menu');
    await user.click(item('Edit order'));
    expect(onEdit).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Job order 4711' })).toBe(sheet);
  });

  it('E04-S02 a press on a button outside the open menu closes the menu and does not press the button, as the modal menu kept it', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(
      <>
        <Actions />
        <button type="button" onClick={onRemove}>
          Remove all
        </button>
      </>,
    );
    await user.click(trigger());
    await screen.findByRole('menu');

    pressAsABrowserDoes(screen.getByRole('button', { name: 'Remove all' }));

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onRemove).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove all' }));
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('E04-S02 a right press outside that closes the menu with no click after it leaves the next keyboard click to the button it reaches', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    render(
      <>
        <Actions />
        <button type="button" onClick={onRemove}>
          Remove all
        </button>
      </>,
    );
    await user.click(trigger());
    await screen.findByRole('menu');
    const remove = screen.getByRole('button', { name: 'Remove all' });

    act(() => {
      fireEvent.pointerDown(remove, { pointerType: 'mouse', pointerId: 1, button: 2 });
      fireEvent.pointerUp(remove, { pointerType: 'mouse', pointerId: 1, button: 2 });
    });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    // Enter or Space on a focused button: a click with detail 0 and no pointerdown before it.
    act(() => {
      fireEvent.click(remove, { detail: 0 });
    });
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it("E04-S02 a press on a sheet's backdrop while a menu in it is open closes only the menu", async () => {
    const user = userEvent.setup();
    const onSheetOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onSheetOpenChange}>
        <SheetContent>
          <SheetTitle>Job order 4711</SheetTitle>
          <Actions />
        </SheetContent>
      </Sheet>,
    );
    await screen.findByRole('dialog', { name: 'Job order 4711' });
    await user.click(trigger());
    await screen.findByRole('menu');

    const backdrop = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
    expect(backdrop).not.toBeNull();
    pressAsABrowserDoes(backdrop as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Job order 4711' })).toBeDefined();
  });

  it('E04-S02 Tab from a menu inside a sheet moves focus to the control after the trigger in the sheet, and Tab after the last one stays in the sheet', async () => {
    const user = userEvent.setup();
    const onSheetOpenChange = vi.fn();
    render(
      <>
        <button type="button">Page</button>
        <Sheet open onOpenChange={onSheetOpenChange}>
          <SheetContent showCloseButton={false}>
            <SheetTitle>Job order 4711</SheetTitle>
            <button type="button">Save</button>
            <Actions />
            <button type="button">Done</button>
          </SheetContent>
        </Sheet>
      </>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Job order 4711' });
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(item('Edit order')));

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Done' }));

    await user.tab();

    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(onSheetOpenChange).not.toHaveBeenCalled();
  });

  it("E04-S02 a function finalFocus that answers false leaves focus where the item's action put it, or off the trigger when the action moved none", async () => {
    const user = userEvent.setup();
    const onOpenChangeComplete = vi.fn();
    // In a browser body.focus() moves no focus; the test DOM's would.
    const bodyFocus = vi.spyOn(document.body, 'focus').mockImplementation(() => {});
    try {
      function Filters({ toInput }: { toInput: boolean }) {
        const input = useRef<HTMLInputElement>(null);
        return (
          <>
            <input aria-label="Note" ref={input} />
            <DropdownMenu onOpenChangeComplete={onOpenChangeComplete}>
              <DropdownMenuTrigger>Filters</DropdownMenuTrigger>
              <DropdownMenuContent finalFocus={() => false}>
                <DropdownMenuItem
                  onClick={() => {
                    if (toInput) input.current?.focus();
                  }}
                >
                  Add note
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        );
      }
      render(<Filters toInput />);
      const filters = screen.getByRole('button', { name: 'Filters' });
      act(() => filters.focus());
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Add note' })),
      );
      await user.keyboard('{Enter}');
      await waitFor(() => expect(onOpenChangeComplete).toHaveBeenLastCalledWith(false));
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Note' }));
      cleanup();

      onOpenChangeComplete.mockClear();
      render(<Filters toInput={false} />);
      const again = screen.getByRole('button', { name: 'Filters' });
      act(() => again.focus());
      await user.keyboard('{Enter}');
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Add note' })),
      );
      await user.keyboard('{Escape}');
      await waitFor(() => expect(onOpenChangeComplete).toHaveBeenLastCalledWith(false));
      expect(document.activeElement).not.toBe(again);
    } finally {
      bodyFocus.mockRestore();
    }
  });

  it('E04-S02 a trigger rendered with its own id names the menu, when the menu has no name of its own', async () => {
    const user = userEvent.setup();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger render={<button type="button" id="order-7-actions" />}>
          Order 7 actions
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Edit order</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    await user.click(screen.getByRole('button', { name: 'Order 7 actions' }));

    const menu = await screen.findByRole('menu', { name: 'Order 7 actions' });
    expect(menu.getAttribute('aria-labelledby')).toBe('order-7-actions');
  });

  it('E04-S02 a trigger rendered as a native button is a plain button in a form unless it sets its own type', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <DropdownMenu>
          {/* biome-ignore lint/a11y/useButtonType: the trigger gives the button its type. */}
          <DropdownMenuTrigger render={<button />}>Sort</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Newest first</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="submit" />}>Save as</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Draft</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger nativeButton={false} render={<span />}>
            More
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Print</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </form>,
    );
    const sort = screen.getByRole('button', { name: 'Sort' });

    expect(sort.getAttribute('type')).toBe('button');
    expect(screen.getByRole('button', { name: 'Save as' }).getAttribute('type')).toBe('submit');
    expect(screen.getByRole('button', { name: 'More' }).hasAttribute('type')).toBe(false);
    await user.click(sort);
    await screen.findByRole('menu');
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('E04-S02 a menu with a trigger that its caller opens takes focus on itself', async () => {
    const user = userEvent.setup();
    function Toolbar() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open actions
          </button>
          <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
            <DropdownMenuContent aria-label="Actions">
              <DropdownMenuItem>Edit order</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      );
    }
    render(<Toolbar />);

    await user.click(screen.getByRole('button', { name: 'Open actions' }));

    const menu = await screen.findByRole('menu', { name: 'Actions' });
    await waitFor(() => expect(document.activeElement).toBe(menu));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Open actions' }));
    const again = await screen.findByRole('menu', { name: 'Actions' });
    await waitFor(() => expect(document.activeElement).toBe(again));
  });

  it('E04-S02 a menu whose caller refused to open it from the trigger takes focus when the caller opens it later, on the first item as UI SDK keeps the refused opening', async () => {
    const user = userEvent.setup();
    function Toolbar() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open actions
          </button>
          <DropdownMenu open={open} onOpenChange={(next) => !next && setOpen(false)}>
            <DropdownMenuTrigger>Actions</DropdownMenuTrigger>
            <DropdownMenuContent aria-label="Actions">
              <DropdownMenuItem>Edit order</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      );
    }
    render(<Toolbar />);
    act(() => screen.getByRole('button', { name: 'Actions' }).focus());
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('menu')).toBeNull();

    act(() => screen.getByRole('button', { name: 'Open actions' }).focus());
    await user.keyboard('{Enter}');

    const menu = await screen.findByRole('menu', { name: 'Actions' });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(menu).getByRole('menuitem', { name: 'Edit order' }),
      ),
    );
  });

  it("E04-S02 a tap on a sheet's backdrop while a menu inside the sheet is open closes only the menu", async () => {
    const user = userEvent.setup();
    const onSheetOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onSheetOpenChange}>
        <SheetContent>
          <SheetTitle>Job order 4711</SheetTitle>
          <Actions />
        </SheetContent>
      </Sheet>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'Job order 4711' });
    await user.click(trigger());
    await screen.findByRole('menu');

    tapAsABrowserDoes(document.querySelector('[data-slot="sheet-overlay"]') as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Job order 4711' })).toBe(sheet);
  });
});
