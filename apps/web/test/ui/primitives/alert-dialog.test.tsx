// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../../../src/ui/primitives/alert-dialog.tsx';
import { Button } from '../../../src/ui/primitives/button.tsx';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../src/ui/primitives/select.tsx';
import { Sheet, SheetContent, SheetTitle } from '../../../src/ui/primitives/sheet.tsx';

afterEach(cleanup);

type OpenChange = (open: boolean, details: { reason: string }) => void;

// Archive article, as ConfirmDialog builds it: a trigger rendered as the caller's button, the
// question, Cancel and the confirm action, between two page buttons.
function Archive({
  onOpenChange,
  onArchive = () => {},
  running = false,
  size,
}: {
  onOpenChange?: OpenChange;
  onArchive?: () => void;
  running?: boolean;
  size?: 'default' | 'sm';
}) {
  return (
    <>
      <button type="button">Before</button>
      <AlertDialog onOpenChange={onOpenChange}>
        <AlertDialogTrigger render={<Button variant="outline">Archive</Button>} />
        <AlertDialogContent className="caller" size={size}>
          <AlertDialogHeader>
            <AlertDialogMedia>!</AlertDialogMedia>
            <AlertDialogTitle>Archive article AX-500?</AlertDialogTitle>
            <AlertDialogDescription>
              Archived articles are hidden from lists.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={running}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onArchive}>
              Archive article
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <button type="button">After</button>
    </>
  );
}

const trigger = () => screen.getByRole('button', { name: 'Archive' });
const alertDialog = (name = 'Archive article AX-500?') =>
  screen.findByRole('alertdialog', { name });
const overlay = () => document.querySelector<HTMLElement>('[data-slot="alert-dialog-overlay"]');
const scrollLocked = () =>
  [document.documentElement, document.body].some(
    (element) => element.style.overflow === 'hidden' || element.style.overflowY === 'hidden',
  );

async function openArchive(props: React.ComponentProps<typeof Archive> = {}) {
  const user = userEvent.setup();
  const { container } = render(<Archive {...props} />);
  await user.click(trigger());
  const content = await alertDialog();
  return { user, content, container };
}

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

describe('AlertDialog', () => {
  it('E04-S02 the trigger opens a modal alert dialog named by its question and described by its text, in the body', async () => {
    const { content, container } = await openArchive();

    expect(content.getAttribute('aria-modal')).toBe('true');
    const description = screen.getByText('Archived articles are hidden from lists.');
    expect(content.getAttribute('aria-describedby')).toBe(description.id);
    expect(container.contains(content)).toBe(false);
    expect(document.body.contains(content)).toBe(true);
  });

  it("E04-S02 the trigger renders as the caller's button and says it opens a dialog", () => {
    render(<Archive />);

    expect(trigger().dataset.slot).toBe('button');
    expect(trigger().dataset.variant).toBe('outline');
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog');
  });

  it("E04-S02 the content keeps its data-slot, its size and the caller's class, and its parts keep theirs", async () => {
    const { content } = await openArchive({ size: 'sm' });

    expect(content.dataset.slot).toBe('alert-dialog-content');
    expect(content.dataset.size).toBe('sm');
    expect(content.classList.contains('caller')).toBe(true);
    for (const slot of [
      'alert-dialog-header',
      'alert-dialog-media',
      'alert-dialog-title',
      'alert-dialog-description',
      'alert-dialog-footer',
    ]) {
      expect(content.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull();
    }
    expect(overlay()).not.toBeNull();
  });

  it('E04-S02 the content is size default unless the caller says sm', async () => {
    const { content } = await openArchive();

    expect(content.dataset.size).toBe('default');
  });

  it('E04-S02 opening moves focus to Cancel, the first button', async () => {
    await openArchive();

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' })),
    );
  });

  it('E04-S02 Cancel is an outline button that closes the dialog and returns focus to the trigger', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const { user, content } = await openArchive({ onOpenChange });
    const cancel = within(content).getByRole('button', { name: 'Cancel' });
    expect(cancel.dataset.variant).toBe('outline');

    await user.click(cancel);

    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: 'close-press' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  it('E04-S02 Escape closes the dialog and returns focus to the trigger', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const { user } = await openArchive({ onOpenChange });
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Cancel'));

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: 'escape-key' }),
    );
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  it('E04-S02 a press on the overlay leaves the dialog open', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const { content } = await openArchive({ onOpenChange });
    onOpenChange.mockClear();

    pressAsABrowserDoes(overlay() as HTMLElement);
    // A press inside the dialog after it, so the overlay's press has had its turn.
    await userEvent.setup().click(screen.getByText('Archived articles are hidden from lists.'));

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBe(content);
  });

  it('E04-S02 the action runs its onClick and leaves closing to the caller', async () => {
    const onArchive = vi.fn();
    const onOpenChange = vi.fn<OpenChange>();
    const { user, content } = await openArchive({ onArchive, onOpenChange });
    onOpenChange.mockClear();
    const action = within(content).getByRole('button', { name: 'Archive article' });
    expect(action.dataset.variant).toBe('destructive');

    await user.click(action);

    expect(onArchive).toHaveBeenCalledOnce();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBe(content);
  });

  it('E04-S02 a disabled Cancel is a disabled button', async () => {
    const { content } = await openArchive({ running: true });

    expect(
      (within(content).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('E04-S02 Tab stays inside the dialog: from the action to Cancel, and Shift+Tab back', async () => {
    const { user, content } = await openArchive();
    const cancel = within(content).getByRole('button', { name: 'Cancel' });
    const action = within(content).getByRole('button', { name: 'Archive article' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));

    await user.tab();
    expect(document.activeElement).toBe(action);
    await user.tab();
    expect(document.activeElement).toBe(cancel);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(action);
  });

  it('E04-S02 the page outside is inert or hidden and its scroll locked while the dialog is open', async () => {
    const { user } = await openArchive();
    const before = screen.getByText('Before');

    await waitFor(() => expect(before.closest('[inert], [aria-hidden="true"]')).not.toBeNull());
    await waitFor(() => expect(scrollLocked()).toBe(true));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(before.closest('[inert], [aria-hidden="true"]')).toBeNull());
    await waitFor(() => expect(scrollLocked()).toBe(false));
  });

  it('E04-S02 a controlled dialog opens from its open prop without calling onOpenChange, with focus where initialFocus says', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    function Block() {
      const reason = useRef<HTMLTextAreaElement>(null);
      return (
        <AlertDialog open onOpenChange={onOpenChange}>
          <AlertDialogContent initialFocus={reason}>
            <AlertDialogTitle>Block Anna Berg?</AlertDialogTitle>
            <label>
              Reason
              <textarea ref={reason} />
            </label>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
          </AlertDialogContent>
        </AlertDialog>
      );
    }
    render(<Block />);

    await alertDialog('Block Anna Berg?');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Reason' })),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 finalFocus as a function sends focus to the element it returns after closing', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      const heading = useRef<HTMLHeadingElement>(null);
      return (
        <>
          <h1 ref={heading} tabIndex={-1}>
            Article AX-500
          </h1>
          <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger render={<Button>Archive</Button>} />
            <AlertDialogContent finalFocus={() => heading.current}>
              <AlertDialogTitle>Archive article AX-500?</AlertDialogTitle>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
            </AlertDialogContent>
          </AlertDialog>
        </>
      );
    }
    const user = userEvent.setup();
    render(<Page />);
    await user.click(trigger());
    await alertDialog();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Article AX-500' })),
    );
  });

  it("E04-S02 a description with the caller's id describes the dialog", async () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Remove role?</AlertDialogTitle>
          <AlertDialogDescription id="lead">Planner at Plant A.</AlertDialogDescription>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>,
    );

    expect((await alertDialog('Remove role?')).getAttribute('aria-describedby')).toBe('lead');
  });

  it("E04-S02 the caller's aria-describedby on the content wins over the description's", async () => {
    render(
      <AlertDialog open>
        <AlertDialogContent aria-describedby="lead details">
          <AlertDialogTitle>Archive equipment group?</AlertDialogTitle>
          <AlertDialogDescription id="lead">Its machines stay.</AlertDialogDescription>
          <p id="details">2 machines.</p>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>,
    );

    expect((await alertDialog('Archive equipment group?')).getAttribute('aria-describedby')).toBe(
      'lead details',
    );
  });
  it('E04-S02 an alert dialog opened from a sheet takes focus, and Escape closes only it, with focus back on its trigger in the sheet', async () => {
    const user = userEvent.setup();
    const onSheetOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onSheetOpenChange}>
        <SheetContent>
          <SheetTitle>My draft, 1 change</SheetTitle>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="outline">Discard draft</Button>} />
            <AlertDialogContent>
              <AlertDialogTitle>Discard all 1 change?</AlertDialogTitle>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction>Discard 1 change</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SheetContent>
      </Sheet>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'My draft, 1 change' });
    const discard = within(sheet).getByRole('button', { name: 'Discard draft' });

    await user.click(discard);
    const content = await alertDialog('Discard all 1 change?');
    await waitFor(() =>
      expect(document.activeElement).toBe(within(content).getByRole('button', { name: 'Cancel' })),
    );
    await user.tab();
    expect(document.activeElement).toBe(
      within(content).getByRole('button', { name: 'Discard 1 change' }),
    );
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(discard));
    expect(onSheetOpenChange).not.toHaveBeenCalled();
  });
  it('E04-S02 Tab from a select, the last control in the alert dialog, closes the list and keeps focus in the dialog', async () => {
    const user = userEvent.setup();
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Block Anna Berg?</AlertDialogTitle>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Select items={[{ value: 'left', label: 'Left the company' }]} defaultValue="left">
            <SelectTrigger aria-label="Reason">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="left">Left the company</SelectItem>
            </SelectContent>
          </Select>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const content = await alertDialog('Block Anna Berg?');
    act(() => within(content).getByRole('combobox', { name: 'Reason' }).focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(content.contains(document.activeElement)).toBe(true);
  });
});
