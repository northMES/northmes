// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxTrigger,
  useComboboxAnchor,
} from '../../../src/ui/primitives/combobox.tsx';
import { Sheet, SheetContent, SheetTitle } from '../../../src/ui/primitives/sheet.tsx';

afterEach(cleanup);

it('removes one selected chip without clearing the other selection', async () => {
  const changed = vi.fn();
  function Picker() {
    const anchor = useComboboxAnchor();
    return (
      <Combobox multiple defaultValue={['Planner', 'Viewer']} onValueChange={changed}>
        <ComboboxChips ref={anchor}>
          <ComboboxChip value="Planner">Planner</ComboboxChip>
          <ComboboxChip value="Viewer">Viewer</ComboboxChip>
          <ComboboxChipsInput aria-label="Roles" />
        </ComboboxChips>
      </Combobox>
    );
  }
  render(<Picker />);
  const remove = screen.getByRole('button', { name: 'Remove Planner' });
  await userEvent.setup().click(remove);
  expect(changed).toHaveBeenCalledWith(['Viewer']);
});

const roles: Record<string, { name: string; line: string; locked?: boolean }> = {
  'role-operator': { name: 'Operator', line: 'Custom role. 2 permissions.' },
  'role-planner': { name: 'Planner', line: 'Planning, default role. 3 permissions.' },
  'role-viewer': { name: 'Viewer', line: 'Planning, default role. 1 permission.' },
  'role-shift': { name: 'Shift lead', line: 'Needs Release orders.', locked: true },
};

const groups = [
  { value: 'You can assign these at Plant A', items: ['role-operator', 'role-planner'] },
  { value: 'Needs permissions you do not hold at Plant A', items: ['role-viewer', 'role-shift'] },
];

// Role on Add role (design core-304, AS3): a combobox whose items are groups of role ids, rendered
// through the list's and the collection's functions, filtered by the role's name, inside a form
// whose key handler hears what the combobox lets through.
function RolePicker({
  onChange = () => {},
  onHighlight = () => {},
  onFormKey,
  initial = '',
}: {
  onChange?: (id: string) => void;
  onHighlight?: (id: string | undefined) => void;
  onFormKey?: (event: React.KeyboardEvent) => void;
  initial?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the screen's key handler around its form.
    <div data-testid="form" onKeyDown={onFormKey}>
      <label htmlFor="role">Role</label>
      <Combobox
        items={groups}
        value={value === '' ? null : value}
        onValueChange={(next) => {
          const id = typeof next === 'string' ? next : '';
          onChange(id);
          setValue(id);
        }}
        itemToStringLabel={(id: string) => roles[id]?.name ?? ''}
        onItemHighlighted={(id) => onHighlight(typeof id === 'string' ? id : undefined)}
      >
        <ComboboxInput
          id="role"
          placeholder="Choose a role"
          className="w-full"
          aria-describedby="role-hint"
        />
        <ComboboxContent>
          <ComboboxEmpty>No role has that name.</ComboboxEmpty>
          <ComboboxList>
            {(group: (typeof groups)[number]) => (
              <ComboboxGroup key={group.value} items={[...group.items]}>
                <ComboboxLabel>{group.value}</ComboboxLabel>
                <ComboboxCollection>
                  {(id: string) => {
                    const role = roles[id];
                    if (role === undefined) return null;
                    return (
                      <ComboboxItem key={id} value={id} disabled={role.locked}>
                        <span className="flex min-w-0 flex-col">
                          <span data-role-name>{role.name}</span>
                          <span className="text-xs">{role.line}</span>
                        </span>
                      </ComboboxItem>
                    );
                  }}
                </ComboboxCollection>
              </ComboboxGroup>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <p id="role-hint">Roles that need permissions you do not hold stay in the list.</p>
    </div>
  );
}

// By its id: while the list is open, the page outside it may be hidden from the accessibility tree.
const input = () => document.getElementById('role') as HTMLInputElement;
const option = (name: string) => screen.getByRole('option', { name: new RegExp(`^${name}`) });
const names = (scope: HTMLElement) =>
  within(scope)
    .getAllByRole('option')
    .map((each) => each.querySelector('[data-role-name]')?.textContent);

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

describe('Combobox', () => {
  it('disables the input and trigger and hides clear when the combobox is disabled', () => {
    render(
      <Combobox disabled defaultValue="Planner">
        <ComboboxInput aria-label="Role" showClear />
      </Combobox>,
    );
    expect((screen.getByRole('combobox') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Toggle options' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.queryByRole('button', { name: 'Clear selection' })).toBeNull();
  });

  it('Enter can remove an already selected disabled option in multiple mode', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    render(
      <Combobox multiple defaultValue={['Viewer']} onValueChange={changed}>
        <ComboboxInput aria-label="Roles" />
        <ComboboxContent>
          <ComboboxList>
            <ComboboxItem value="Viewer" disabled>
              Viewer
            </ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    await user.click(screen.getByRole('combobox'));
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(changed).toHaveBeenCalledWith([]);
  });

  it('the first Escape in the chips input closes the list, the second reaches the form', async () => {
    const user = userEvent.setup();
    const formEscape = vi.fn();
    render(
      <form onKeyDown={(event) => event.key === 'Escape' && formEscape()}>
        <Combobox multiple>
          <ComboboxChips>
            <ComboboxChipsInput aria-label="Roles" />
          </ComboboxChips>
          <ComboboxContent>
            <ComboboxList>
              <ComboboxItem value="Planner">Planner</ComboboxItem>
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </form>,
    );
    await user.click(screen.getByRole('combobox'));
    await screen.findByRole('listbox');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(formEscape).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(formEscape).toHaveBeenCalledOnce();
  });

  it.each(['controlled', 'uncontrolled'])(
    'allows edits around a disabled selection but refuses to add it back (%s)',
    async (mode) => {
      const user = userEvent.setup();
      const changed = vi.fn();
      function Picker() {
        const [values, setValues] = useState(['Viewer']);
        return (
          <Combobox<string>
            multiple
            {...(mode === 'controlled' ? { value: values } : { defaultValue: ['Viewer'] })}
            onValueChange={(next) => {
              changed(next);
              setValues(next);
            }}
          >
            <ComboboxChips>
              <ComboboxChipsInput aria-label="Roles" />
            </ComboboxChips>
            <ComboboxContent>
              <ComboboxList>
                <ComboboxItem value="Viewer" disabled>
                  Viewer
                </ComboboxItem>
                <ComboboxItem value="Planner">Planner</ComboboxItem>
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        );
      }
      render(<Picker />);
      await user.click(screen.getByRole('combobox'));
      await user.click(await screen.findByRole('option', { name: 'Planner' }));
      expect(changed).toHaveBeenLastCalledWith(['Viewer', 'Planner']);
      await user.click(option('Viewer'));
      expect(changed).toHaveBeenLastCalledWith(['Planner']);
      await user.click(option('Viewer'));
      await user.click(option('Planner'));
      expect(changed.mock.calls).toEqual([[['Viewer', 'Planner']], [['Planner']], [[]]]);
    },
  );

  it('AS3 the input is a combobox named by its label, described by its hint, with its placeholder, that says it opens a listbox', () => {
    render(<RolePicker />);

    expect(screen.getByRole('combobox', { name: 'Role' })).toBe(input());
    expect(input().tagName).toBe('INPUT');
    expect(input().getAttribute('placeholder')).toBe('Choose a role');
    expect(input().getAttribute('aria-describedby')).toContain('role-hint');
    expect(input().getAttribute('aria-expanded')).toBe('false');
    expect(input().getAttribute('aria-autocomplete')).toBe('list');
  });

  it('Tab reaches the standalone trigger and Enter opens the list', async () => {
    const user = userEvent.setup();
    render(
      <Combobox>
        <ComboboxTrigger>Choose a role</ComboboxTrigger>
        <ComboboxContent>
          <ComboboxInput aria-label="Role" showTrigger={false} />
          <ComboboxList>
            <ComboboxItem value="Planner">Planner</ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose a role' }));
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeDefined();
  });

  it('names the clear button for a selected role', async () => {
    const user = userEvent.setup();
    render(
      <Combobox defaultValue="Planner">
        <ComboboxInput aria-label="Role" showClear />
      </Combobox>,
    );
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('');
  });

  it("AS3 the button beside the input that opens the list stays out of the tab order and keeps the button's slot", async () => {
    const user = userEvent.setup();
    render(<RolePicker />);
    const button = screen.getByRole('button', { name: 'Toggle options' });

    expect(button.tabIndex).toBe(-1);
    expect(button.getAttribute('data-slot')).toBe('input-group-button');
    await user.click(button);

    expect(await screen.findByRole('listbox')).toBeDefined();
  });

  it('AS3 a click opens a listbox with the groups named by their labels, each with its roles, and a locked role disabled', async () => {
    const user = userEvent.setup();
    render(<RolePicker />);

    await user.click(input());

    const listbox = await screen.findByRole('listbox');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(input().getAttribute('aria-controls')).toBe(listbox.id);
    const assignable = within(listbox).getByRole('group', {
      name: 'You can assign these at Plant A',
    });
    const needs = within(listbox).getByRole('group', {
      name: 'Needs permissions you do not hold at Plant A',
    });
    expect(names(assignable)).toEqual(['Operator', 'Planner']);
    expect(names(needs)).toEqual(['Viewer', 'Shift lead']);
    expect(option('Shift lead').getAttribute('aria-disabled')).toBe('true');
    expect(option('Planner').getAttribute('data-slot')).toBe('combobox-item');
  });

  it('AS3 typing filters the roles by name, not by their lines, and hides a group with none left; the empty message shows when nothing matches', async () => {
    const user = userEvent.setup();
    render(<RolePicker />);

    await user.click(input());
    await user.keyboard('plan');

    const listbox = await screen.findByRole('listbox');
    await waitFor(() => expect(names(listbox)).toEqual(['Planner']));
    expect(
      within(listbox).queryByRole('group', {
        name: 'Needs permissions you do not hold at Plant A',
      }),
    ).toBeNull();
    expect(screen.queryByText('No role has that name.')).toBeNull();
    expect(document.querySelector('[data-slot="combobox-list"]')?.hasAttribute('data-empty')).toBe(
      false,
    );

    await user.clear(input());
    await user.keyboard('zz');

    await waitFor(() => expect(screen.getByText('No role has that name.')).toBeDefined());
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(document.querySelector('[data-slot="combobox-list"]')?.hasAttribute('data-empty')).toBe(
      true,
    );
  });

  it("AS3 the arrow keys move the highlight through every role, a disabled one included, as the input's active descendant while focus stays in the input, and report the highlighted id", async () => {
    const user = userEvent.setup();
    const onHighlight = vi.fn();
    render(<RolePicker onHighlight={onHighlight} />);
    act(() => input().focus());
    const highlighted = () =>
      document
        .getElementById(input().getAttribute('aria-activedescendant') ?? '')
        ?.querySelector('[data-role-name]')?.textContent;

    await user.keyboard('{ArrowDown}');
    await screen.findByRole('listbox');
    const seen: unknown[] = [highlighted()];
    for (let step = 0; step < 3; step += 1) {
      await user.keyboard('{ArrowDown}');
      seen.push(highlighted());
    }

    expect(seen).toEqual(['Operator', 'Planner', 'Viewer', 'Shift lead']);
    expect(document.activeElement).toBe(input());
    expect(onHighlight).toHaveBeenCalledWith('role-planner');
  });

  it('AS3 Enter chooses the highlighted role, closes the list and the input shows its name', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RolePicker onChange={onChange} />);
    act(() => input().focus());

    await user.keyboard('{ArrowDown}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{Enter}');

    expect(onChange).toHaveBeenCalledWith('role-planner');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(input().value).toBe('Planner');
  });

  it('AS3 a click on a role chooses it, the input shows its name and the option is selected when the list opens again', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RolePicker onChange={onChange} />);

    await user.click(input());
    await user.click(await screen.findByRole('option', { name: /^Viewer/ }));

    expect(onChange).toHaveBeenCalledWith('role-viewer');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(input().value).toBe('Viewer');
    await user.click(input());
    await screen.findByRole('listbox');
    expect(option('Viewer').getAttribute('aria-selected')).toBe('true');
  });

  it('AS3 a click on a disabled role chooses nothing: the list stays open and the input keeps its text', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RolePicker onChange={onChange} />);

    await user.click(input());
    await user.click(await screen.findByRole('option', { name: /^Shift lead/ }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeDefined();
    expect(input().value).toBe('');
  });

  it('AS3 Enter on a highlighted disabled role chooses nothing: the list stays open and the input keeps its text', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RolePicker onChange={onChange} />);
    act(() => input().focus());
    await user.keyboard('{ArrowDown}');
    await screen.findByRole('listbox');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(input().getAttribute('aria-activedescendant')).toBe(option('Shift lead').id);

    await user.keyboard('{Enter}');

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeDefined();
    expect(input().value).toBe('');
  });

  it('AS3 Enter on a disabled role after typing chooses nothing: the input keeps the typed text and the list stays filtered', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RolePicker onChange={onChange} />);
    await user.click(input());
    await user.keyboard('shi');
    const listbox = await screen.findByRole('listbox');
    await waitFor(() => expect(names(listbox)).toEqual(['Shift lead']));
    await user.keyboard('{ArrowDown}');
    expect(input().getAttribute('aria-activedescendant')).toBe(option('Shift lead').id);

    await user.keyboard('{Enter}');

    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe('shi');
    expect(names(screen.getByRole('listbox'))).toEqual(['Shift lead']);
  });

  it("AS3 Enter with no highlight on text that is a disabled role's name chooses nothing and keeps the text", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<RolePicker onChange={onChange} />);
    await user.click(input());
    await user.keyboard('Shift lead');
    const listbox = await screen.findByRole('listbox');
    await waitFor(() => expect(names(listbox)).toEqual(['Shift lead']));
    expect(input().hasAttribute('aria-activedescendant')).toBe(false);

    await user.keyboard('{Enter}');

    expect(onChange).not.toHaveBeenCalled();
    expect(input().value).toBe('Shift lead');
    expect(names(screen.getByRole('listbox'))).toEqual(['Shift lead']);
  });

  it('AS3 typing filters by the labels of the latest itemToStringLabel when the caller passes a new one on each render', async () => {
    const user = userEvent.setup();
    function Picker({ names: labels }: { names: Record<string, string> }) {
      return (
        <Combobox
          items={['role-operator', 'role-planner']}
          itemToStringLabel={(id: string) => labels[id] ?? ''}
        >
          <ComboboxInput id="role" aria-label="Role" />
          <ComboboxContent>
            <ComboboxList>
              {(id: string) => (
                <ComboboxItem key={id} value={id}>
                  <span data-role-name>{labels[id]}</span>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      );
    }
    const { rerender } = render(
      <Picker names={{ 'role-operator': 'Operator', 'role-planner': 'Planner' }} />,
    );
    rerender(<Picker names={{ 'role-operator': 'Bediener', 'role-planner': 'Planer' }} />);

    await user.click(input());
    await user.keyboard('bed');

    const listbox = await screen.findByRole('listbox');
    await waitFor(() => expect(names(listbox)).toEqual(['Bediener']));
  });

  it('AS3 a list opened from an anchor is marked anchored, which keeps it at least as wide as the anchor, and carries no chips mark', async () => {
    const user = userEvent.setup();
    function Anchored({ anchored }: { anchored: boolean }) {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      return (
        <div ref={setAnchor}>
          <Combobox items={['role-operator']}>
            <ComboboxInput id="role" aria-label="Role" />
            <ComboboxContent anchor={anchored ? anchor : undefined}>
              <ComboboxList>
                {(id: string) => (
                  <ComboboxItem key={id} value={id}>
                    {id}
                  </ComboboxItem>
                )}
              </ComboboxList>
            </ComboboxContent>
          </Combobox>
        </div>
      );
    }
    render(<Anchored anchored />);
    await user.click(input());
    await screen.findByRole('listbox');
    const content = document.querySelector('[data-slot="combobox-content"]') as HTMLElement;
    expect(content.hasAttribute('data-anchored')).toBe(true);
    expect(content.hasAttribute('data-chips')).toBe(false);
    expect(content.className).toContain('data-anchored:min-w-(--anchor-width)');
    cleanup();

    render(<Anchored anchored={false} />);
    await user.click(input());
    await screen.findByRole('listbox');
    const plain = document.querySelector('[data-slot="combobox-content"]') as HTMLElement;
    expect(plain.hasAttribute('data-anchored')).toBe(false);
    expect(plain.hasAttribute('data-chips')).toBe(false);
  });

  it("AS3 Escape on a closed combobox reaches the screen around it, such as a dialog's Escape", async () => {
    const user = userEvent.setup();
    const formEscapes = vi.fn();
    render(<RolePicker onFormKey={(event) => event.key === 'Escape' && formEscapes()} />);
    act(() => input().focus());

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('listbox')).toBeNull();
    expect(formEscapes).toHaveBeenCalledOnce();
  });

  it("AS3 Escape closes the list without choosing and goes no further, so a screen's Escape stack waits", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const formEscapes = vi.fn();
    render(
      <RolePicker
        onChange={onChange}
        onFormKey={(event) => event.key === 'Escape' && formEscapes()}
      />,
    );
    await user.click(input());
    await screen.findByRole('listbox');

    await user.keyboard('{ArrowDown}{Escape}');

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(document.activeElement).toBe(input());
    expect(onChange).not.toHaveBeenCalled();
    expect(formEscapes).not.toHaveBeenCalled();
  });

  it('AS3 a chosen role shows its name in the input from the start', () => {
    render(<RolePicker initial="role-planner" />);

    expect(input().value).toBe('Planner');
  });

  it('AS3 the list renders in the body, outside the form that holds its input', async () => {
    const user = userEvent.setup();
    render(<RolePicker />);

    await user.click(input());

    const listbox = await screen.findByRole('listbox');
    expect(screen.getByTestId('form').contains(listbox)).toBe(false);
  });

  it('AS3 Escape after typing closes the list and the input shows the chosen role again', async () => {
    const user = userEvent.setup();
    render(<RolePicker initial="role-viewer" />);
    await user.click(input());
    await screen.findByRole('listbox');

    await user.keyboard('pla');
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(input().value).toBe('Viewer');
  });

  it.each([
    ['press', pressAsABrowserDoes],
    ['tap', tapAsABrowserDoes],
  ])(
    "AS3 inside a sheet, a %s on the sheet's backdrop closes only the list",
    async (_kind, press) => {
      const user = userEvent.setup();
      const onSheetOpenChange = vi.fn();
      render(
        <Sheet open onOpenChange={onSheetOpenChange}>
          <SheetContent showCloseButton={false}>
            <SheetTitle>Add role</SheetTitle>
            <RolePicker />
          </SheetContent>
        </Sheet>,
      );
      await screen.findByRole('dialog', { name: 'Add role' });
      await user.click(input());
      await screen.findByRole('listbox');

      press(document.querySelector('[data-slot="sheet-overlay"]') as HTMLElement);

      await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
      expect(onSheetOpenChange).not.toHaveBeenCalled();
    },
  );
});
