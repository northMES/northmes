// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../../src/ui/primitives/button.tsx';
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../../../src/ui/primitives/combobox.tsx';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../src/ui/primitives/dialog.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../src/ui/primitives/dropdown-menu.tsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../src/ui/primitives/select.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../src/ui/primitives/tooltip.tsx';

afterEach(cleanup);

type OpenChange = (open: boolean, details: { reason: string }) => void;

// Combine into a run, as the Gantt opens it: a controlled dialog without a trigger, with a caller's
// data attribute and class, a form field and the footer's buttons.
function RunDialog({
  open = true,
  onOpenChange = () => {},
  onOpenChangeComplete,
  initialFocus,
  finalFocus,
  showCloseButton,
}: {
  open?: boolean;
  onOpenChange?: OpenChange;
  onOpenChangeComplete?: (open: boolean) => void;
  initialFocus?: React.ComponentProps<typeof DialogContent>['initialFocus'];
  finalFocus?: React.ComponentProps<typeof DialogContent>['finalFocus'];
  showCloseButton?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <DialogContent
        data-run-dialog
        className="caller"
        initialFocus={initialFocus}
        finalFocus={finalFocus}
        showCloseButton={showCloseButton}
      >
        <DialogHeader>
          <DialogTitle>Combine into a run</DialogTitle>
          <DialogDescription>Three job orders on CNC 1.</DialogDescription>
        </DialogHeader>
        <label>
          Run name
          <input />
        </label>
        <DialogFooter showCloseButton>
          <Button>Combine</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// A dialog its trigger opens, between two page buttons.
function WithTrigger({ onOpenChange }: { onOpenChange?: OpenChange }) {
  return (
    <>
      <button type="button">Before</button>
      <Dialog onOpenChange={onOpenChange}>
        <DialogTrigger render={<Button variant="outline" />}>Reset password</DialogTrigger>
        <DialogContent>
          <DialogTitle>Temporary password</DialogTitle>
          <button type="button">Copy</button>
          <DialogClose render={<Button />}>Done</DialogClose>
        </DialogContent>
      </Dialog>
      <button type="button">After</button>
    </>
  );
}

// A dialog with a menu inside it.
function WithMenu({ onOpenChange }: { onOpenChange?: OpenChange }) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Combine into a run</DialogTitle>
        <DropdownMenu>
          <DropdownMenuTrigger>Order</DropdownMenuTrigger>
          <DropdownMenuContent aria-label="Order">
            <DropdownMenuItem>Earliest first</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </DialogContent>
    </Dialog>
  );
}

const dialog = (name = 'Combine into a run') => screen.findByRole('dialog', { name });
// The footer's Close comes first in the page, then the corner's.
const closeButtons = (content: HTMLElement) =>
  within(content).getAllByRole('button', { name: 'Close' });
const scrollLocked = () =>
  [document.documentElement, document.body].some(
    (element) => element.style.overflow === 'hidden' || element.style.overflowY === 'hidden',
  );
const overlay = () => document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]');

// A mouse press as a browser dispatches it: a pointerdown whose default is prevented skips the mouse
// events, and the click still follows. user-event leaves that click out.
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

// A dialog with a select, a combobox and a tooltip's trigger inside it.
function WithPopups({
  onOpenChange,
  multiple = false,
}: {
  onOpenChange?: OpenChange;
  multiple?: boolean;
}) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Combine into a run</DialogTitle>
        <Select items={[{ value: 'cnc-1', label: 'CNC 1' }]} defaultValue="cnc-1">
          <SelectTrigger aria-label="Machine">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cnc-1">CNC 1</SelectItem>
          </SelectContent>
        </Select>
        <Combobox items={['Ada', 'Grace']} multiple={multiple}>
          <ComboboxInput aria-label="Planner" />
          <ComboboxContent>
            <ComboboxList>
              {(name: string) => (
                <ComboboxItem key={name} value={name}>
                  {name}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
        <Tooltip>
          <TooltipTrigger>Due date</TooltipTrigger>
          <TooltipContent>Due on Friday</TooltipContent>
        </Tooltip>
      </DialogContent>
    </Dialog>
  );
}

type FocusTarget = React.ComponentProps<typeof DialogContent>['finalFocus'];

// A page whose Supply line 2 button opens the run dialog; finalFocus 'heading' sends focus to the
// Ada Lovelace heading through a ref.
function OpenedFromAButton({
  initialFocus,
  finalFocus,
  onOpenChangeComplete,
}: {
  initialFocus?: FocusTarget;
  finalFocus?: FocusTarget | 'heading';
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Ada Lovelace
      </h1>
      <button type="button" onClick={() => setOpen(true)}>
        Supply line 2
      </button>
      <RunDialog
        open={open}
        onOpenChange={setOpen}
        onOpenChangeComplete={onOpenChangeComplete}
        initialFocus={initialFocus}
        finalFocus={finalFocus === 'heading' ? heading : finalFocus}
      />
    </>
  );
}

async function openFromTheButton(user: ReturnType<typeof userEvent.setup>) {
  const line = screen.getByRole('button', { name: 'Supply line 2' });
  await user.click(line);
  await dialog();
  return line;
}

describe('Dialog', () => {
  it('does not open from a custom trigger with boolean aria-disabled', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(
      <Dialog onOpenChange={onOpenChange}>
        <DialogTrigger nativeButton={false} render={<div />} aria-disabled={true}>
          Open
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Combine into a run</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole('button', { name: 'Open' });
    expect(trigger.tabIndex).toBe(-1);
    await user.click(trigger);
    act(() => trigger.focus());
    await user.keyboard('{Enter} ');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it.each([{ disabled: true }, { 'aria-disabled': true }, { 'aria-disabled': 'true' as const }])(
    'keeps a disabled custom Close out of the tab order and ignores activation: %o',
    async (disabled) => {
      const user = userEvent.setup();
      const onOpenChange = vi.fn<OpenChange>();
      render(
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent>
            <DialogTitle>Combine into a run</DialogTitle>
            <DialogClose nativeButton={false} render={<div />} {...disabled}>
              Done
            </DialogClose>
          </DialogContent>
        </Dialog>,
      );
      const close = within(await dialog()).getByRole('button', { name: 'Done' });
      expect(close.tabIndex).toBe(-1);
      await user.click(close);
      act(() => close.focus());
      await user.keyboard('{Enter} ');
      expect(onOpenChange).not.toHaveBeenCalled();
    },
  );

  it('keeps the caller description when a dialog also has its own description', async () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby="details">
          <DialogTitle>Combine into a run</DialogTitle>
          <DialogDescription>Three orders.</DialogDescription>
          <p id="details">All run on CNC 1.</p>
        </DialogContent>
      </Dialog>,
    );
    expect((await dialog()).getAttribute('aria-describedby')).toBe('details');
  });

  it.each(['{Enter}', ' '])('activates custom trigger and close buttons with %s', async (key) => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger nativeButton={false} render={<div />}>
          Open
        </DialogTrigger>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Combine into a run</DialogTitle>
          <DialogClose nativeButton={false} render={<div />}>
            Done
          </DialogClose>
        </DialogContent>
      </Dialog>,
    );
    await user.tab();
    const trigger = screen.getByRole('button', { name: 'Open' });
    expect(document.activeElement).toBe(trigger);
    await user.keyboard(key);
    const close = within(await dialog()).getByRole('button', { name: 'Done' });
    await waitFor(() => expect(document.activeElement).toBe(close));
    await user.keyboard(key);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('passes open state to a rendered trigger', async () => {
    render(
      <Dialog>
        <DialogTrigger
          render={(props, state) => (
            <button type="button" {...props}>
              {state.open ? 'Close' : 'Open'}
            </button>
          )}
        />
        <DialogContent>
          <DialogTitle>Combine into a run</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const trigger = screen.getByRole('button', { name: 'Open' });
    await userEvent.setup().click(trigger);
    await dialog();
    expect(trigger.textContent).toBe('Close');
  });

  it('E04-S02 an open dialog is a modal dialog named by its title and described by its description, in the body', async () => {
    render(
      <section data-testid="screen">
        <RunDialog />
      </section>,
    );

    const content = await dialog();
    expect(content.getAttribute('aria-modal')).toBe('true');
    const description = screen.getByText('Three job orders on CNC 1.');
    expect(content.getAttribute('aria-describedby')).toBe(description.id);
    expect(screen.getByTestId('screen').contains(content)).toBe(false);
    expect(document.body.contains(content)).toBe(true);
  });

  it("E04-S02 the content keeps its data-slot, the caller's class and the caller's data attribute", async () => {
    render(<RunDialog />);

    const content = await dialog();
    expect(content.getAttribute('data-slot')).toBe('dialog-content');
    expect(content.classList.contains('caller')).toBe(true);
    expect(content.hasAttribute('data-run-dialog')).toBe(true);
    expect(document.querySelector('[data-run-dialog]')).toBe(content);
  });

  it('E04-S02 the title, description, header, footer and overlay keep their data-slot', async () => {
    render(<RunDialog />);

    await dialog();
    expect(screen.getByRole('heading', { name: 'Combine into a run' }).dataset.slot).toBe(
      'dialog-title',
    );
    expect(screen.getByText('Three job orders on CNC 1.').dataset.slot).toBe('dialog-description');
    expect(document.querySelector('[data-slot="dialog-header"]')).not.toBeNull();
    expect(document.querySelector('[data-slot="dialog-footer"]')).not.toBeNull();
    expect(overlay()).not.toBeNull();
  });

  it('E04-S02 opening moves focus to the first control in the dialog', async () => {
    render(<RunDialog />);

    await dialog();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Run name' })),
    );
  });

  it('skips CSS-hidden controls when initialFocus falls back to the first control', async () => {
    render(
      <Dialog open>
        <DialogContent initialFocus={() => null}>
          <DialogTitle>Combine into a run</DialogTitle>
          <div style={{ display: 'none' }}>
            <button type="button">Hidden</button>
          </div>
          <button type="button" style={{ visibility: 'hidden' }}>
            Unavailable
          </button>
          <input aria-label="Run name" />
        </DialogContent>
      </Dialog>,
    );
    await dialog();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox')));
  });

  it('E04-S02 initialFocus as a ref puts focus on its element', async () => {
    function WithRef() {
      const combine = useRef<HTMLButtonElement>(null);
      return (
        <Dialog open>
          <DialogContent initialFocus={combine}>
            <DialogTitle>Combine into a run</DialogTitle>
            <input aria-label="Run name" />
            <button ref={combine} type="button">
              Combine
            </button>
          </DialogContent>
        </Dialog>
      );
    }
    render(<WithRef />);

    await dialog();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Combine' })),
    );
  });

  it('E04-S02 initialFocus as a function puts focus on the element it returns', async () => {
    render(
      <RunDialog
        initialFocus={() => document.querySelector<HTMLElement>('[data-run-dialog] button')}
      />,
    );

    const content = await dialog();
    await waitFor(() => expect(document.activeElement).toBe(content.querySelector('button')));
  });

  it('E04-S02 the close button in the corner is named Close and closes the dialog', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<RunDialog onOpenChange={onOpenChange} />);
    const content = await dialog();
    const corner = closeButtons(content).at(-1) as HTMLElement;
    expect(closeButtons(content)).toHaveLength(2);

    await user.click(corner);

    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: 'close-press' }),
    );
  });

  it('E04-S02 showCloseButton false leaves the corner button out', async () => {
    render(<RunDialog showCloseButton={false} />);

    const content = await dialog();
    expect(closeButtons(content)).toHaveLength(1);
  });

  it("E04-S02 the footer's Close button closes the dialog", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<RunDialog showCloseButton={false} onOpenChange={onOpenChange} />);
    const content = await dialog();

    await user.click(within(content).getByRole('button', { name: 'Close' }));

    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: 'close-press' }),
    );
  });

  it('E04-S02 Escape closes the dialog with the escape-key reason', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<RunDialog onOpenChange={onOpenChange} />);
    await dialog();
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: 'escape-key' }),
    );
  });

  it('E04-S02 a press on the overlay closes the dialog with the outside-press reason', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    render(<RunDialog onOpenChange={onOpenChange} />);
    await dialog();

    pressAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() =>
      expect(onOpenChange).toHaveBeenCalledWith(
        false,
        expect.objectContaining({ reason: 'outside-press' }),
      ),
    );
  });

  it('E04-S02 a press inside the dialog keeps it open', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<RunDialog onOpenChange={onOpenChange} />);
    const content = await dialog();

    await user.click(screen.getByText('Three job orders on CNC 1.'));
    await user.click(within(content).getByRole('button', { name: 'Combine' }));

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 Tab from the last control wraps to the first, and Shift+Tab back to the last', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Page</button>
        <RunDialog />
      </>,
    );
    const content = await dialog();
    const input = within(content).getByRole('textbox', { name: 'Run name' });
    await waitFor(() => expect(document.activeElement).toBe(input));
    const corner = closeButtons(content).at(-1);

    await user.tab();
    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(corner);
    await user.tab();
    expect(document.activeElement).toBe(input);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(corner);
  });

  it('E04-S02 the page outside an open dialog is inert or hidden, and comes back when it closes', async () => {
    function Page() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button">Page</button>
          <RunDialog open={open} onOpenChange={setOpen} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Page />);
    await dialog();
    const page = screen.getByText('Page');

    await waitFor(() => expect(page.closest('[inert], [aria-hidden="true"]')).not.toBeNull());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(page.closest('[inert], [aria-hidden="true"]')).toBeNull();
  });

  it("E04-S02 an open dialog locks the page's scroll, and closing it unlocks it", async () => {
    const user = userEvent.setup();
    function Page() {
      const [open, setOpen] = useState(true);
      return <RunDialog open={open} onOpenChange={setOpen} />;
    }
    render(<Page />);
    await dialog();

    await waitFor(() => expect(scrollLocked()).toBe(true));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(scrollLocked()).toBe(false));
  });

  it('E04-S02 the trigger, rendered as its render element, says it opens a dialog and opens it with the trigger-press reason', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithTrigger onOpenChange={onOpenChange} />);
    const trigger = screen.getByRole('button', { name: 'Reset password' });
    expect(trigger.dataset.slot).toBe('button');
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');

    await user.click(trigger);

    await dialog('Temporary password');
    expect(onOpenChange).toHaveBeenLastCalledWith(
      true,
      expect.objectContaining({ reason: 'trigger-press' }),
    );
  });

  it('E04-S02 Escape closes a dialog its trigger opened and returns focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<WithTrigger />);
    const trigger = screen.getByRole('button', { name: 'Reset password' });
    await user.click(trigger);
    await dialog('Temporary password');

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("E04-S02 a Close part rendered as the caller's button closes the dialog and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(<WithTrigger />);
    const trigger = screen.getByRole('button', { name: 'Reset password' });
    await user.click(trigger);
    const content = await dialog('Temporary password');

    await user.click(within(content).getByRole('button', { name: 'Done' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("E04-S02 a description rendered as the caller's element still describes the dialog", async () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Temporary password for Ada</DialogTitle>
          <DialogDescription render={<div />} className="flex flex-col gap-1">
            <p>Give it to Ada.</p>
          </DialogDescription>
        </DialogContent>
      </Dialog>,
    );

    const content = await dialog('Temporary password for Ada');
    const description = screen.getByText('Give it to Ada.').parentElement as HTMLElement;
    expect(description.tagName).toBe('DIV');
    expect(description.dataset.slot).toBe('dialog-description');
    expect(content.getAttribute('aria-describedby')).toBe(description.id);
  });

  it('E04-S02 finalFocus as a function sends focus to the element it returns after closing', async () => {
    function Page() {
      const [open, setOpen] = useState(true);
      const heading = useRef<HTMLHeadingElement>(null);
      return (
        <>
          <h1 ref={heading} tabIndex={-1}>
            Ada Lovelace
          </h1>
          <RunDialog open={open} onOpenChange={setOpen} finalFocus={() => heading.current} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Page />);
    await dialog();
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Ada Lovelace' })),
    );
  });

  it('E04-S02 finalFocus as a function that answers true returns focus to the element focused before the dialog opened', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Supply line 2
          </button>
          <RunDialog open={open} onOpenChange={setOpen} finalFocus={() => true} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Page />);
    const line = screen.getByRole('button', { name: 'Supply line 2' });
    await user.click(line);
    await dialog();
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(document.activeElement).toBe(line));
  });

  it('E04-S02 Escape while a menu inside the dialog is open closes only the menu', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithMenu onOpenChange={onOpenChange} />);
    const content = await dialog();
    act(() => within(content).getByRole('button', { name: 'Order' }).focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu', { name: 'Order' });

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Combine into a run' })).toBe(content);
  });

  it('E04-S02 a press on the overlay while a menu inside the dialog is open closes only the menu', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithMenu onOpenChange={onOpenChange} />);
    const content = await dialog();
    await user.click(within(content).getByRole('button', { name: 'Order' }));
    await screen.findByRole('menu', { name: 'Order' });

    pressAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Combine into a run' })).toBe(content);
  });

  it('E04-S02 a dialog a menu item opens keeps focus on its initial focus once the menu has closed', async () => {
    function Board() {
      const [open, setOpen] = useState(false);
      const toDialog = useRef(false);
      return (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger>Actions for 1003.10</DropdownMenuTrigger>
            <DropdownMenuContent
              aria-label="Actions for 1003.10"
              finalFocus={() => (toDialog.current ? false : true)}
            >
              <DropdownMenuItem
                onClick={() => {
                  toDialog.current = true;
                  setOpen(true);
                }}
              >
                Move
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent
              data-move-dialog
              initialFocus={() =>
                document.querySelector<HTMLElement>('[data-move-dialog] input:checked')
              }
            >
              <DialogTitle>Move 1003.10</DialogTitle>
              <label>
                <input type="radio" name="machine" />
                CNC 1
              </label>
              <label>
                <input type="radio" name="machine" defaultChecked />
                CNC 2
              </label>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Board />);
    await user.click(screen.getByRole('button', { name: 'Actions for 1003.10' }));
    await screen.findByRole('menu', { name: 'Actions for 1003.10' });

    await user.click(screen.getByRole('menuitem', { name: 'Move' }));

    const content = await dialog('Move 1003.10');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(within(content).getByRole('radio', { name: 'CNC 2' })),
    );
  });

  it('E04-S02 Tab from a menu inside the dialog closes the menu and keeps focus in the dialog', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(
      <>
        <button type="button">Page</button>
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent showCloseButton={false}>
            <DialogTitle>Combine into a run</DialogTitle>
            <button type="button">Combine</button>
            <DropdownMenu>
              <DropdownMenuTrigger>Order</DropdownMenuTrigger>
              <DropdownMenuContent aria-label="Order">
                <DropdownMenuItem>Earliest first</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </DialogContent>
        </Dialog>
      </>,
    );
    const content = await dialog();
    act(() => within(content).getByRole('button', { name: 'Order' }).focus());
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Earliest first' })),
    );

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(content.contains(document.activeElement)).toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 Tab from a select inside the dialog closes the list and keeps focus in the dialog', async () => {
    const user = userEvent.setup();
    render(
      <Dialog open>
        <DialogContent showCloseButton={false}>
          <DialogTitle>Combine into a run</DialogTitle>
          <button type="button">Combine</button>
          <Select items={[{ value: 'cnc-1', label: 'CNC 1' }]} defaultValue="cnc-1">
            <SelectTrigger aria-label="Machine">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cnc-1">CNC 1</SelectItem>
            </SelectContent>
          </Select>
        </DialogContent>
      </Dialog>,
    );
    const content = await dialog();
    act(() => within(content).getByRole('combobox', { name: 'Machine' }).focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(content.contains(document.activeElement)).toBe(true);
  });

  it('E04-S02 a tap on the overlay closes the dialog with the outside-press reason', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    render(<RunDialog onOpenChange={onOpenChange} />);
    await dialog();

    tapAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() =>
      expect(onOpenChange).toHaveBeenCalledWith(
        false,
        expect.objectContaining({ reason: 'outside-press' }),
      ),
    );
  });

  it('E04-S02 a tap on the overlay while a menu inside the dialog is open closes only the menu', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithMenu onOpenChange={onOpenChange} />);
    const content = await dialog();
    await user.click(within(content).getByRole('button', { name: 'Order' }));
    await screen.findByRole('menu', { name: 'Order' });

    tapAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 a tap on the overlay while a select inside the dialog is open closes only the list', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithPopups onOpenChange={onOpenChange} />);
    const content = await dialog();
    await user.click(within(content).getByRole('combobox', { name: 'Machine' }));
    await screen.findByRole('listbox');

    tapAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 a tap on the overlay while a combobox inside the dialog is open closes only the list', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithPopups onOpenChange={onOpenChange} />);
    const content = await dialog();
    await user.click(within(content).getByRole('combobox', { name: 'Planner' }));
    await screen.findByRole('listbox');

    tapAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'E04-S02 a press on the overlay closes only the combobox list (multiple: %s)',
    async (multiple) => {
      const user = userEvent.setup();
      const onOpenChange = vi.fn<OpenChange>();
      render(<WithPopups onOpenChange={onOpenChange} multiple={multiple} />);
      const content = await dialog();
      await user.click(within(content).getByRole('combobox', { name: 'Planner' }));
      await screen.findByRole('listbox');

      pressAsABrowserDoes(overlay() as HTMLElement);

      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      expect(onOpenChange).not.toHaveBeenCalled();
    },
  );

  it('E04-S02 a press on the overlay while a tooltip in the dialog is open closes the dialog', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithPopups onOpenChange={onOpenChange} />);
    const content = await dialog();
    act(() => within(content).getByRole('button', { name: 'Due date' }).focus());
    await screen.findByRole('tooltip');

    pressAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() =>
      expect(onOpenChange).toHaveBeenCalledWith(
        false,
        expect.objectContaining({ reason: 'outside-press' }),
      ),
    );
  });

  it('E04-S02 initialFocus true puts focus on the first control in the dialog', async () => {
    render(<RunDialog initialFocus={true} />);

    await dialog();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Run name' })),
    );
  });

  it.each([
    ['null', () => null],
    ['true', () => true as const],
    ['nothing', () => undefined],
  ])(
    'E04-S02 initialFocus as a function that answers %s puts focus on the first control in the dialog',
    async (_answer, initialFocus) => {
      render(<RunDialog initialFocus={initialFocus} />);

      await dialog();
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Run name' })),
      );
    },
  );

  it('E04-S02 initialFocus false leaves focus where it was as the dialog opens', async () => {
    const user = userEvent.setup();
    const complete = vi.fn();
    render(<OpenedFromAButton initialFocus={false} onOpenChangeComplete={complete} />);

    const line = await openFromTheButton(user);

    await waitFor(() => expect(complete).toHaveBeenLastCalledWith(true));
    await act(async () => {});
    expect(document.activeElement).toBe(line);
  });

  it('E04-S02 finalFocus true returns focus to the element focused before the dialog opened', async () => {
    const user = userEvent.setup();
    render(<OpenedFromAButton finalFocus={true} />);
    const line = await openFromTheButton(user);
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(document.activeElement).toBe(line));
  });

  it('E04-S02 finalFocus as a ref sends focus to its element after closing', async () => {
    const user = userEvent.setup();
    render(<OpenedFromAButton finalFocus="heading" />);
    await openFromTheButton(user);
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Ada Lovelace' })),
    );
  });

  it('E04-S02 finalFocus as a function that answers null returns focus to the element focused before the dialog opened', async () => {
    const user = userEvent.setup();
    render(<OpenedFromAButton finalFocus={() => null} />);
    const line = await openFromTheButton(user);
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(document.activeElement).toBe(line));
  });

  it('E04-S02 finalFocus false moves focus nowhere after closing', async () => {
    const user = userEvent.setup();
    const complete = vi.fn();
    render(<OpenedFromAButton finalFocus={false} onOpenChangeComplete={complete} />);
    const line = await openFromTheButton(user);
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(complete).toHaveBeenLastCalledWith(false));
    await act(async () => {});
    expect(document.activeElement).not.toBe(line);
    expect(document.activeElement).toBe(document.body);
  });

  it('E04-S02 finalFocus as a function that answers nothing moves focus nowhere after closing, as Base UI did', async () => {
    const user = userEvent.setup();
    const complete = vi.fn();
    render(<OpenedFromAButton finalFocus={() => undefined} onOpenChangeComplete={complete} />);
    const line = await openFromTheButton(user);
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(complete).toHaveBeenLastCalledWith(false));
    await act(async () => {});
    expect(document.activeElement).not.toBe(line);
    expect(document.activeElement).toBe(document.body);
  });

  it('E04-S02 Escape that closes the dialog goes no further, so the screen around it hears none', async () => {
    const user = userEvent.setup();
    const screenEscapes = vi.fn();
    const onOpenChange = vi.fn<OpenChange>();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: the screen's key handler around the dialog.
      <div onKeyDown={(event) => event.key === 'Escape' && screenEscapes()}>
        <RunDialog onOpenChange={onOpenChange} />
      </div>,
    );
    await dialog();
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: 'escape-key' }),
    );
    expect(screenEscapes).not.toHaveBeenCalled();
  });

  it('E04-S02 Escape while a tooltip the pointer opened in the dialog shows closes the tooltip and leaves the dialog open', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(<WithPopups onOpenChange={onOpenChange} />);
    const content = await dialog();
    await user.hover(within(content).getByRole('button', { name: 'Due date' }));
    await screen.findByRole('tooltip');
    act(() => within(content).getByRole('combobox', { name: 'Machine' }).focus());
    expect(screen.getByRole('tooltip')).toBeDefined();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 a new ref the caller passes to the content gets the node, and the old one lets go of it', async () => {
    const first = vi.fn<(node: HTMLDivElement | null) => void>();
    const second = vi.fn<(node: HTMLDivElement | null) => void>();
    const view = render(
      <Dialog open>
        <DialogContent ref={first}>
          <DialogTitle>Combine into a run</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const content = await dialog();
    expect(first).toHaveBeenLastCalledWith(content);

    view.rerender(
      <Dialog open>
        <DialogContent ref={second}>
          <DialogTitle>Combine into a run</DialogTitle>
        </DialogContent>
      </Dialog>,
    );

    expect(second).toHaveBeenLastCalledWith(content);
    expect(first).toHaveBeenLastCalledWith(null);
  });

  it("E04-S02 the cleanup a caller's ref returns runs as the content unmounts, as React 19 calls it", async () => {
    const seen = vi.fn<(node: HTMLDivElement | null) => void>();
    const cleaned = vi.fn();
    const view = render(
      <Dialog open>
        <DialogContent
          ref={(node) => {
            seen(node);
            return cleaned;
          }}
        >
          <DialogTitle>Combine into a run</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    await dialog();

    view.unmount();

    expect(cleaned).toHaveBeenCalledTimes(1);
    expect(seen).not.toHaveBeenCalledWith(null);
  });
});
