// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '../../../src/ui/primitives/select.tsx';
import { Sheet, SheetContent, SheetTitle } from '../../../src/ui/primitives/sheet.tsx';

afterEach(cleanup);

const noRole = '__none__';

const roles = [
  { value: noRole, label: 'No role' },
  { value: 'role-shift', label: 'Shift lead' },
  { value: 'role-planner', label: 'Planner' },
  { value: 'role-viewer', label: 'Viewer' },
];

// Start from on New role (design core-304, RO11): a labelled select whose trigger shows the chosen
// role through its own value children, inside a form whose key handler hears what the select lets
// through.
function StartFrom({
  onFormKey,
  onChange = () => {},
  initial = '',
}: {
  onFormKey?: (event: React.KeyboardEvent) => void;
  onChange?: (value: string) => void;
  initial?: string;
}) {
  const [value, setValue] = useState(initial);
  const chosen = roles.find((role) => role.value === value);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the screen's key handler around its form.
    <div data-testid="form" onKeyDown={onFormKey}>
      <label htmlFor="start-from">Start from</label>
      <Select
        value={value === '' ? noRole : value}
        onValueChange={(next) => {
          const picked = next === noRole || next === null ? '' : String(next);
          onChange(picked);
          setValue(picked);
        }}
        items={roles}
      >
        <SelectTrigger id="start-from" className="w-full" aria-describedby="start-from-hint">
          <SelectValue>
            {chosen === undefined ? 'Start empty' : `${chosen.label} (custom)`}
          </SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start">
          {roles.map((role) => (
            <SelectItem key={role.value} value={role.value}>
              {role.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p id="start-from-hint">The new role starts with no permissions.</p>
    </div>
  );
}

const trigger = () => screen.getByRole('combobox', { name: 'Start from' });
const option = (name: string) => screen.getByRole('option', { name });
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

const shown = () => trigger().querySelector('[data-slot="select-value"]')?.textContent;

it('shows scroll arrows only in directions with more options and scrolls on hover', async () => {
  await openWith('{Enter}');
  const list = screen.getByRole('listbox');
  Object.defineProperties(list, {
    clientHeight: { value: 80 },
    scrollHeight: { value: 240 },
  });
  fireEvent.scroll(list);
  const up = () => list.querySelector('[data-slot="select-scroll-up-button"]');
  const down = () => list.querySelector('[data-slot="select-scroll-down-button"]');
  expect(up()).toBeNull();
  const arrow = down();
  if (!arrow) throw new Error('Missing scroll down arrow');
  fireEvent.pointerOver(arrow);
  await waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
  fireEvent.pointerOut(arrow);
  list.scrollTop = 160;
  fireEvent.scroll(list);
  expect(up()).not.toBeNull();
  expect(down()).toBeNull();
});

async function openWith(key: string, initial?: string) {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<StartFrom onChange={onChange} initial={initial} />);
  act(() => trigger().focus());
  await user.keyboard(key);
  const listbox = await screen.findByRole('listbox');
  return { user, listbox, onChange };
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

describe('Select', () => {
  it('falls back to the value for inherited label keys', () => {
    render(
      <Select defaultValue="constructor" items={{ other: 'Other' }}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
      </Select>,
    );
    expect(screen.getByRole('combobox').textContent).toBe('constructor');
  });

  it('reveals the down arrow when more options arrive without a resize', async () => {
    await openWith('{Enter}');
    const list = screen.getByRole('listbox');
    Object.defineProperties(list, {
      clientHeight: { value: 80 },
      scrollHeight: { get: () => list.querySelectorAll('[role=option]').length * 20 },
    });
    expect(list.querySelector('[data-slot="select-scroll-down-button"]')).toBeNull();
    const added = document.createElement('div');
    added.setAttribute('role', 'option');
    list.append(added);
    await waitFor(() =>
      expect(list.querySelector('[data-slot="select-scroll-down-button"]')).not.toBeNull(),
    );
  });
  it('RO11 the trigger is a combobox named by its label, described by its hint, that shows the value through its children', () => {
    render(<StartFrom initial="role-planner" />);

    expect(trigger().getAttribute('aria-describedby')).toContain('start-from-hint');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    expect(trigger().getAttribute('data-slot')).toBe('select-trigger');
    expect(trigger().getAttribute('data-size')).toBe('default');
    expect(shown()).toBe('Planner (custom)');
  });

  it('RO11 a click opens a listbox of the items in order, with the chosen one selected and focused', async () => {
    const user = userEvent.setup();
    render(<StartFrom initial="role-planner" />);

    await user.click(trigger());

    const listbox = await screen.findByRole('listbox');
    expect(listbox.closest('[data-slot="select-content"]')).not.toBeNull();
    expect(
      within(listbox)
        .getAllByRole('option')
        .map((each) => each.textContent),
    ).toEqual(['No role', 'Shift lead', 'Planner', 'Viewer']);
    expect(option('Planner').getAttribute('aria-selected')).toBe('true');
    expect(option('Planner').getAttribute('data-slot')).toBe('select-item');
    expect(option('Viewer').getAttribute('aria-selected')).not.toBe('true');
    await waitFor(() => expect(document.activeElement).toBe(option('Planner')));
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
  });

  it('RO11 Enter, Space and ArrowDown on the trigger open the list on the chosen item', async () => {
    for (const key of ['{Enter}', ' ', '{ArrowDown}']) {
      await openWith(key);
      await waitFor(() => expect(document.activeElement).toBe(option('No role')));
      cleanup();
    }
  });

  it('RO11 the arrow keys move through the items, Home and End go to the ends, and typing goes to the item that starts with it', async () => {
    const { user } = await openWith('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(option('Shift lead'));
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(option('Viewer'));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(option('No role'));
    await user.keyboard('p');
    expect(document.activeElement).toBe(option('Planner'));
  });

  it('RO11 Enter chooses the focused item, closes the list, returns focus to the trigger and shows the choice', async () => {
    const { user, onChange } = await openWith('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));

    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');

    expect(onChange).toHaveBeenCalledWith('role-planner');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
    expect(shown()).toBe('Planner (custom)');
  });

  it('RO11 a click on an item chooses it, and No role chooses nothing', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<StartFrom onChange={onChange} initial="role-viewer" />);

    await user.click(trigger());
    await user.click(await screen.findByRole('option', { name: 'No role' }));

    expect(onChange).toHaveBeenCalledWith('');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(shown()).toBe('Start empty');
  });

  it("RO11 Escape closes the list without choosing, returns focus to the trigger and goes no further, so a screen's Escape stack waits", async () => {
    const user = userEvent.setup();
    const formEscapes = vi.fn();
    const onChange = vi.fn();
    render(
      <StartFrom
        onChange={onChange}
        onFormKey={(event) => event.key === 'Escape' && formEscapes()}
      />,
    );
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await screen.findByRole('listbox');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));

    await user.keyboard('{ArrowDown}{Escape}');

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(trigger()));
    expect(onChange).not.toHaveBeenCalled();
    expect(formEscapes).not.toHaveBeenCalled();
  });

  it('RO11 a press outside closes the list without choosing', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<StartFrom onChange={onChange} />);

    await user.click(trigger());
    await screen.findByRole('listbox');
    await user.click(document.body);

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });

  it('RO11 the list renders in the body, outside the form that holds its trigger', async () => {
    const { listbox } = await openWith('{Enter}');

    expect(screen.getByTestId('form').contains(listbox)).toBe(false);
  });

  it('RO11 a group is named by its label, and a separator is no option', async () => {
    const user = userEvent.setup();
    render(
      <Select defaultValue="cnc-1">
        <SelectTrigger aria-label="Machine">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectLabel>Turning</SelectLabel>
            <SelectItem value="cnc-1">CNC 1</SelectItem>
          </SelectGroup>
          <SelectSeparator />
          <SelectItem value="mill-1">Mill 1</SelectItem>
        </SelectContent>
      </Select>,
    );

    await user.click(screen.getByRole('combobox', { name: 'Machine' }));

    const group = await screen.findByRole('group', { name: 'Turning' });
    expect(group.getAttribute('data-slot')).toBe('select-group');
    expect(within(group).getByRole('option', { name: 'CNC 1' })).toBeDefined();
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('RO11 a value without value children shows the chosen item', () => {
    render(
      <Select defaultValue="mill-1" items={[{ value: 'mill-1', label: 'Mill 1, hall B' }]}>
        <SelectTrigger aria-label="Machine">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="mill-1">Mill 1</SelectItem>
        </SelectContent>
      </Select>,
    );

    expect(
      screen.getByRole('combobox', { name: 'Machine' }).querySelector('[data-slot="select-value"]')
        ?.textContent,
    ).toBe('Mill 1, hall B');
  });
  it('RO11 Tab from the open list closes it and moves focus to the control after the trigger, Shift+Tab to the control before it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">Before</button>
        <StartFrom />
        <button type="button">After</button>
      </>,
    );
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));

    await user.tab();

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));

    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));

    await user.tab({ shift: true });

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Before' }));
  });

  it('RO11 a press on a button outside the open list closes the list and does not press the button', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <>
        <StartFrom />
        <button type="button" onClick={onSave}>
          Save role
        </button>
      </>,
    );
    await user.click(trigger());
    await screen.findByRole('listbox');

    pressAsABrowserDoes(screen.getByRole('button', { name: 'Save role' }));

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onSave).not.toHaveBeenCalled();
  });

  it('RO11 a right press outside that closes the list with no click after it leaves the next keyboard click to the button it reaches', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <>
        <StartFrom />
        <button type="button" onClick={onSave}>
          Save role
        </button>
      </>,
    );
    await user.click(trigger());
    await screen.findByRole('listbox');
    const save = screen.getByRole('button', { name: 'Save role' });

    act(() => {
      fireEvent.pointerDown(save, { pointerType: 'mouse', pointerId: 1, button: 2 });
      fireEvent.pointerUp(save, { pointerType: 'mouse', pointerId: 1, button: 2 });
    });
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());

    // Enter or Space on a focused button: a click with detail 0 and no pointerdown before it.
    act(() => {
      fireEvent.click(save, { detail: 0 });
    });
    expect(onSave).toHaveBeenCalledOnce();
  });

  it("RO11 inside a sheet, Escape and a press on the sheet's backdrop close only the list, and Tab stays in the sheet", async () => {
    const user = userEvent.setup();
    const onSheetOpenChange = vi.fn();
    render(
      <>
        <button type="button">Page</button>
        <Sheet open onOpenChange={onSheetOpenChange}>
          <SheetContent showCloseButton={false}>
            <SheetTitle>New role</SheetTitle>
            <StartFrom />
          </SheetContent>
        </Sheet>
      </>,
    );
    const sheet = await screen.findByRole('dialog', { name: 'New role' });

    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();

    await user.click(trigger());
    await screen.findByRole('listbox');
    const backdrop = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
    expect(backdrop).not.toBeNull();
    pressAsABrowserDoes(backdrop as HTMLElement);
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();

    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(document.activeElement).toBe(option('No role')));
    await user.tab();
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(sheet.contains(document.activeElement)).toBe(true);
    expect(onSheetOpenChange).not.toHaveBeenCalled();
  });

  it("RO11 inside a sheet, a tap on the sheet's backdrop closes only the list", async () => {
    const user = userEvent.setup();
    const onSheetOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onSheetOpenChange}>
        <SheetContent showCloseButton={false}>
          <SheetTitle>New role</SheetTitle>
          <StartFrom />
        </SheetContent>
      </Sheet>,
    );
    await screen.findByRole('dialog', { name: 'New role' });
    await user.click(trigger());
    await screen.findByRole('listbox');

    tapAsABrowserDoes(document.querySelector('[data-slot="sheet-overlay"]') as HTMLElement);

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(onSheetOpenChange).not.toHaveBeenCalled();
  });
});
