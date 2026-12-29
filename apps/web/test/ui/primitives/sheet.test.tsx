// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../../src/ui/primitives/button.tsx';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../../src/ui/primitives/sheet.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../../src/ui/primitives/tooltip.tsx';

afterEach(cleanup);

type OpenChange = (open: boolean, details: { reason: string }) => void;

// Filters on Roles, as the roles screen builds it: a trigger rendered as the caller's button, a
// bottom sheet with a header, a field and a footer whose Close is the caller's button.
function Filters({
  onOpenChange,
  side = 'bottom',
  showCloseButton,
}: {
  onOpenChange?: OpenChange;
  side?: 'top' | 'right' | 'bottom' | 'left';
  showCloseButton?: boolean;
}) {
  return (
    <>
      <button type="button">Before</button>
      <Sheet onOpenChange={onOpenChange}>
        <SheetTrigger render={<Button variant="outline" />}>Filters</SheetTrigger>
        <SheetContent side={side} className="caller" showCloseButton={showCloseButton}>
          <SheetHeader>
            <SheetTitle>Filters</SheetTitle>
            <SheetDescription>Narrow the roles list.</SheetDescription>
          </SheetHeader>
          <label>
            Name
            <input />
          </label>
          <SheetFooter>
            <SheetClose render={<Button variant="outline" />}>Done</SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <button type="button">After</button>
    </>
  );
}

// The Gantt's details drawer: a controlled sheet without a trigger, with a caller's data attribute.
function Details({
  open = true,
  onOpenChange = () => {},
  onOpenChangeComplete,
  initialFocus,
  finalFocus,
}: {
  open?: boolean;
  onOpenChange?: OpenChange;
  onOpenChangeComplete?: (open: boolean) => void;
  initialFocus?: () => HTMLElement | true | null | undefined;
  finalFocus?: () => HTMLElement | true | null | undefined;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} onOpenChangeComplete={onOpenChangeComplete}>
      <SheetContent
        side="right"
        data-details-drawer
        initialFocus={initialFocus}
        finalFocus={finalFocus}
      >
        <SheetHeader>
          <SheetTitle>1003.10</SheetTitle>
        </SheetHeader>
        <button type="button">Actions for 1003.10</button>
      </SheetContent>
    </Sheet>
  );
}

const trigger = () => screen.getByRole('button', { name: 'Filters' });
const sheet = (name = 'Filters') => screen.findByRole('dialog', { name });
const overlay = () => document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
const scrollLocked = () =>
  [document.documentElement, document.body].some(
    (element) => element.style.overflow === 'hidden' || element.style.overflowY === 'hidden',
  );

async function openFilters(props: React.ComponentProps<typeof Filters> = {}) {
  const user = userEvent.setup();
  const { container } = render(<Filters {...props} />);
  await user.click(trigger());
  const content = await sheet();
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

// The Gantt with a row that opens the Details drawer, whose finalFocus is the given function.
function GanttWithDetails({
  finalFocus,
  onOpenChangeComplete,
}: {
  finalFocus: () => HTMLElement | true | null | undefined;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Row 1003.10
      </button>
      <Details
        open={open}
        onOpenChange={setOpen}
        finalFocus={finalFocus}
        onOpenChangeComplete={onOpenChangeComplete}
      />
    </>
  );
}

describe('Sheet', () => {
  it('keeps the caller description when a sheet also has its own description', async () => {
    render(
      <Sheet open>
        <SheetContent aria-describedby="details">
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow the roles list.</SheetDescription>
          <p id="details">Only active roles are shown.</p>
        </SheetContent>
      </Sheet>,
    );
    expect((await sheet()).getAttribute('aria-describedby')).toBe('details');
  });

  it('opens and closes with Space on custom buttons', async () => {
    const user = userEvent.setup();
    render(
      <Sheet>
        <SheetTrigger nativeButton={false} render={<div />}>
          Open
        </SheetTrigger>
        <SheetContent showCloseButton={false}>
          <SheetTitle>Filters</SheetTitle>
          <SheetClose nativeButton={false} render={<div />}>
            Done
          </SheetClose>
        </SheetContent>
      </Sheet>,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard(' ');
    const close = within(await sheet()).getByRole('button', { name: 'Done' });
    await waitFor(() => expect(document.activeElement).toBe(close));
    await user.keyboard(' ');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('E04-S02 the trigger opens a modal dialog named by its title and described by its description, in the body', async () => {
    const { content, container } = await openFilters();

    expect(content.getAttribute('aria-modal')).toBe('true');
    const description = screen.getByText('Narrow the roles list.');
    expect(content.getAttribute('aria-describedby')).toBe(description.id);
    expect(container.contains(content)).toBe(false);
    expect(document.body.contains(content)).toBe(true);
  });

  it("E04-S02 the trigger renders as the caller's button and says it opens a dialog", () => {
    render(<Filters />);

    expect(trigger().dataset.variant).toBe('outline');
    expect(trigger().getAttribute('aria-haspopup')).toBe('dialog');
  });

  it("E04-S02 the content has UI SDK's dialog slot, keeps its side and the caller's class, and its parts keep theirs", async () => {
    const { content } = await openFilters();

    // UI SDK keeps focus in the dialog it finds by its own slot.
    expect(content.dataset.slot).toBe('dialog-content');
    expect(content.dataset.side).toBe('bottom');
    expect(content.classList.contains('caller')).toBe(true);
    for (const slot of ['sheet-header', 'sheet-title', 'sheet-description', 'sheet-footer']) {
      expect(content.querySelector(`[data-slot="${slot}"]`), slot).not.toBeNull();
    }
    expect(overlay()).not.toBeNull();
  });

  it('E04-S02 the content comes from the right unless the caller names a side', async () => {
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Navigation</SheetTitle>
        </SheetContent>
      </Sheet>,
    );

    expect((await sheet('Navigation')).dataset.side).toBe('right');
  });

  it("E04-S02 the content keeps the caller's data attribute, dir and style", async () => {
    render(
      <Sheet open>
        <SheetContent
          data-sidebar="sidebar"
          dir="rtl"
          style={{ '--sidebar-width': '18rem' } as React.CSSProperties}
        >
          <SheetTitle>Navigation</SheetTitle>
        </SheetContent>
      </Sheet>,
    );

    const content = await sheet('Navigation');
    expect(content.dataset.sidebar).toBe('sidebar');
    expect(content.getAttribute('dir')).toBe('rtl');
    expect(content.style.getPropertyValue('--sidebar-width')).toBe('18rem');
  });

  it('E04-S02 opening moves focus to the first control in the sheet', async () => {
    await openFilters();

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Name' })),
    );
  });

  it('E04-S02 the close button in the corner is named Close, closes the sheet and returns focus to the trigger', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const { user, content } = await openFilters({ onOpenChange });

    await user.click(within(content).getByRole('button', { name: 'Close' }));

    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: 'close-press' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  it('E04-S02 showCloseButton false leaves the corner button out', async () => {
    const { content } = await openFilters({ showCloseButton: false });

    expect(within(content).queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it("E04-S02 a Close part rendered as the caller's button closes the sheet", async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const { user, content } = await openFilters({ onOpenChange });
    const done = within(content).getByRole('button', { name: 'Done' });
    expect(done.dataset.variant).toBe('outline');

    await user.click(done);

    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: 'close-press' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('E04-S02 Escape closes the sheet and returns focus to the trigger', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const { user } = await openFilters({ onOpenChange });
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'));

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenLastCalledWith(
      false,
      expect.objectContaining({ reason: 'escape-key' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
  });

  it('E04-S02 a press on the overlay closes the sheet with the outside-press reason', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    render(<Details onOpenChange={onOpenChange} />);
    await sheet('1003.10');

    pressAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() =>
      expect(onOpenChange).toHaveBeenCalledWith(
        false,
        expect.objectContaining({ reason: 'outside-press' }),
      ),
    );
  });

  it('E04-S02 a press inside the sheet keeps it open', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    const user = userEvent.setup();
    render(<Details onOpenChange={onOpenChange} />);
    const content = await sheet('1003.10');

    await user.click(within(content).getByRole('heading', { name: '1003.10' }));
    await user.click(within(content).getByRole('button', { name: 'Actions for 1003.10' }));

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 Tab from the last control wraps to the first, and Shift+Tab back to the last', async () => {
    const { user, content } = await openFilters();
    const input = within(content).getByRole('textbox', { name: 'Name' });
    const close = within(content).getByRole('button', { name: 'Close' });
    await waitFor(() => expect(document.activeElement).toBe(input));

    await user.tab();
    await user.tab();
    expect(document.activeElement).toBe(close);
    await user.tab();
    expect(document.activeElement).toBe(input);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(close);
  });

  it('E04-S02 the page outside is inert or hidden while the sheet is open, and comes back when it closes', async () => {
    const { user } = await openFilters();
    const before = screen.getByText('Before');

    await waitFor(() => expect(before.closest('[inert], [aria-hidden="true"]')).not.toBeNull());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(before.closest('[inert], [aria-hidden="true"]')).toBeNull());
  });

  it("E04-S02 an open sheet locks the page's scroll, and closing it unlocks it", async () => {
    const { user } = await openFilters();

    await waitFor(() => expect(scrollLocked()).toBe(true));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(scrollLocked()).toBe(false));
  });

  it('E04-S02 a controlled sheet opens from its open prop with focus on its first control, without calling onOpenChange', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    render(<Details onOpenChange={onOpenChange} />);

    await sheet('1003.10');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Actions for 1003.10' }),
      ),
    );
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('E04-S02 finalFocus as a function sends focus to the element it returns after the sheet closes', async () => {
    function Gantt() {
      const [open, setOpen] = useState(true);
      const row = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={row} type="button">
            Row 1003.10
          </button>
          <Details open={open} onOpenChange={setOpen} finalFocus={() => row.current} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Gantt />);
    await sheet('1003.10');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Actions for 1003.10'));

    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Row 1003.10' })),
    );
  });

  it('E04-S02 a tap on the overlay closes the sheet with the outside-press reason', async () => {
    const onOpenChange = vi.fn<OpenChange>();
    await openFilters({ onOpenChange });

    tapAsABrowserDoes(overlay() as HTMLElement);

    await waitFor(() =>
      expect(onOpenChange).toHaveBeenLastCalledWith(
        false,
        expect.objectContaining({ reason: 'outside-press' }),
      ),
    );
  });

  it("E04-S02 the content keeps UI SDK's dialog slot and carries a caller's data-slot as its sheet slot, as the sidebar's on a phone", async () => {
    render(
      <Sheet open>
        <SheetContent data-slot="sidebar">
          <SheetTitle>Navigation</SheetTitle>
        </SheetContent>
      </Sheet>,
    );

    const content = await sheet('Navigation');
    expect(content.dataset.slot).toBe('dialog-content');
    expect(content.dataset.sheetSlot).toBe('sidebar');
  });

  it('E04-S02 Escape that closes the sheet goes no further, so the screen around it hears none', async () => {
    const user = userEvent.setup();
    const screenEscapes = vi.fn();
    const onOpenChange = vi.fn<OpenChange>();
    render(
      // biome-ignore lint/a11y/noStaticElementInteractions: the screen's key handler around the sheet.
      <div onKeyDown={(event) => event.key === 'Escape' && screenEscapes()}>
        <Details onOpenChange={onOpenChange} />
      </div>,
    );
    await sheet('1003.10');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Actions for 1003.10'));

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(
      false,
      expect.objectContaining({ reason: 'escape-key' }),
    );
    expect(screenEscapes).not.toHaveBeenCalled();
  });

  it('E04-S02 Escape while a tooltip the pointer opened in the sheet shows closes the tooltip and leaves the sheet open', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn<OpenChange>();
    render(
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetTitle>1003.10</SheetTitle>
          <button type="button">Actions for 1003.10</button>
          <Tooltip>
            <TooltipTrigger>Late</TooltipTrigger>
            <TooltipContent>Late by 2 h</TooltipContent>
          </Tooltip>
        </SheetContent>
      </Sheet>,
    );
    const content = await sheet('1003.10');
    await user.hover(within(content).getByRole('button', { name: 'Late' }));
    await screen.findByRole('tooltip');
    act(() => within(content).getByRole('button', { name: 'Actions for 1003.10' }).focus());
    expect(screen.getByRole('tooltip')).toBeDefined();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it.each([
    ['null', () => null],
    ['true', () => true as const],
    ['nothing', () => undefined],
  ])(
    'E04-S02 initialFocus as a function that answers %s puts focus on the first control in the sheet',
    async (_answer, initialFocus) => {
      render(<Details initialFocus={initialFocus} />);

      await sheet('1003.10');
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole('button', { name: 'Actions for 1003.10' }),
        ),
      );
    },
  );

  it('E04-S02 finalFocus as a function that answers null returns focus to the element focused before the sheet opened', async () => {
    const user = userEvent.setup();
    render(<GanttWithDetails finalFocus={() => null} />);
    const row = screen.getByRole('button', { name: 'Row 1003.10' });
    await user.click(row);
    await sheet('1003.10');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Actions for 1003.10'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("E04-S02 finalFocus as a function that answers nothing moves focus nowhere after closing, as the Gantt's drawer asks when its row is gone", async () => {
    const user = userEvent.setup();
    const complete = vi.fn();
    render(<GanttWithDetails finalFocus={() => undefined} onOpenChangeComplete={complete} />);
    const row = screen.getByRole('button', { name: 'Row 1003.10' });
    await user.click(row);
    await sheet('1003.10');
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Actions for 1003.10'));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(complete).toHaveBeenLastCalledWith(false));
    await act(async () => {});
    expect(document.activeElement).not.toBe(row);
    expect(document.activeElement).toBe(document.body);
  });
});
