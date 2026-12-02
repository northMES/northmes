// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Label } from '../../../src/ui/primitives/label.tsx';
import { RadioGroup, RadioGroupItem } from '../../../src/ui/primitives/radio-group.tsx';
import { dimmed } from '../../dimmed.ts';

afterEach(cleanup);

const scopes = [
  { value: 'plant', label: 'This plant' },
  { value: 'company', label: 'Every plant' },
];

/** A group controlled the way the forms control it, each radio named by the label around it. */
function Scope({
  onChange,
  disabled = false,
}: {
  onChange?: (value: string) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState('plant');
  return (
    <>
      <span id="scope">Scope</span>
      <span id="scope-hint">Where the group applies</span>
      <RadioGroup
        aria-labelledby="scope"
        aria-describedby="scope-hint"
        value={value}
        onValueChange={(next) => {
          onChange?.(next);
          setValue(String(next));
        }}
        disabled={disabled}
        className="flex flex-col"
      >
        {scopes.map((choice) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: the radio inside is the control.
          <label key={choice.value}>
            <RadioGroupItem value={choice.value} />
            {choice.label}
          </label>
        ))}
      </RadioGroup>
    </>
  );
}

describe('RadioGroup', () => {
  it('E04-S01 a radio group is named and described by its labels, and each radio by the label around it', () => {
    render(<Scope />);

    const group = screen.getByRole('radiogroup', { name: 'Scope' });
    expect(group.getAttribute('aria-describedby')).toBe('scope-hint');
    expect(group.getAttribute('data-slot')).toBe('radio-group');
    // The caller's classes come after the group's own.
    expect(group.className.split(' ').at(-1)).toBe('flex-col');
    expect(screen.getByRole('radio', { name: 'This plant' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('radio', { name: 'Every plant' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('E04-S01 a radio carries its slot and data-checked or data-unchecked for its classes, and shows its dot only while checked', () => {
    render(<Scope />);

    const checked = screen.getByRole('radio', { name: 'This plant' });
    const unchecked = screen.getByRole('radio', { name: 'Every plant' });
    expect(checked.getAttribute('data-slot')).toBe('radio-group-item');
    expect(checked.hasAttribute('data-checked')).toBe(true);
    expect(unchecked.hasAttribute('data-checked')).toBe(false);
    expect(unchecked.hasAttribute('data-unchecked')).toBe(true);
    expect(checked.querySelector('[data-slot="radio-group-indicator"]')).not.toBeNull();
    expect(unchecked.querySelector('[data-slot="radio-group-indicator"]')).toBeNull();
    // The palette picker's label draws its border from the radio's data-checked.
    expect(checked.closest('label')?.querySelector('[data-checked]')).toBe(checked);
  });

  it('E04-S01 a click on a radio or its label checks it, unchecks the others and reports the value as a string', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Scope onChange={onChange} />);

    await user.click(screen.getByText('Every plant'));

    expect(onChange).toHaveBeenLastCalledWith('company');
    expect(screen.getByRole('radio', { name: 'Every plant' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(screen.getByRole('radio', { name: 'This plant' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('E04-S01 Tab stops once on the checked radio and leaves the group past the radio after it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Scope />
        <button type="button">After</button>
      </>,
    );

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'This plant' }));

    // Every plant follows the checked radio; it is no tab stop of its own.
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));
  });

  it('E04-S01 the arrow keys move focus and the check to the next radio', async () => {
    const user = userEvent.setup();
    render(<Scope />);

    await user.tab();
    await user.keyboard('{ArrowDown}');

    const every = screen.getByRole('radio', { name: 'Every plant' });
    expect(document.activeElement).toBe(every);
    expect(every.getAttribute('aria-checked')).toBe('true');
  });

  // Base UI cancelled Enter on a radio; UI SDK submits the form unless the event is cancelled.
  it('E04-S01 Enter on a radio in a form does not submit the form, and the caller still gets the key', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const onKeyDown = vi.fn();
    render(
      <form aria-label="Rule" onSubmit={onSubmit}>
        <RadioGroup defaultValue="plant" aria-label="Scope">
          <RadioGroupItem value="plant" aria-label="This plant" onKeyDown={onKeyDown} />
          <RadioGroupItem value="company" aria-label="Every plant" />
        </RadioGroup>
        <button type="submit">Save</button>
      </form>,
    );

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'This plant' }));
    await user.keyboard('{Enter}');

    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  // Base UI's radio was a span, which never matched :disabled, so neither a disabled radio nor
  // the label after it dimmed. UI SDK's radio is a button, disabled on its own; the look stays.
  it('E04-S01 a radio disabled on its own, and the label after it, do not dim, as on Base UI', () => {
    render(
      <RadioGroup defaultValue="own" aria-label="Rule">
        <div>
          <RadioGroupItem id="own" value="own" />
          <Label htmlFor="own">Own rule</Label>
        </div>
        <div>
          <RadioGroupItem id="inherit" value="inherit" disabled />
          <Label htmlFor="inherit">Inherit</Label>
        </div>
      </RadioGroup>,
    );

    const inherit = screen.getByRole('radio', { name: 'Inherit' });
    expect(inherit.hasAttribute('data-disabled')).toBe(true);
    expect(dimmed(inherit)).toBe(false);
    expect(dimmed(screen.getByText('Inherit'))).toBe(false);
  });

  it('E04-S01 a disabled group marks its radios disabled and ignores a click', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Scope onChange={onChange} disabled />);

    const every = screen.getByRole('radio', { name: 'Every plant' });
    expect(every.hasAttribute('data-disabled')).toBe(true);

    await user.click(every);

    expect(onChange).not.toHaveBeenCalled();
    expect(every.getAttribute('aria-checked')).toBe('false');
  });

  it("E04-S01 a radio takes the caller's id, labelledby, describedby and classes, as the move dialog and the plants field pass them", () => {
    render(
      <>
        <span id="m1-name">Press 1</span>
        <span id="m1-ends">Ends 14:00</span>
        <RadioGroup value="m1" onValueChange={() => undefined} aria-label="Machine">
          <RadioGroupItem
            id="field-plants"
            value="m1"
            aria-labelledby="m1-name"
            aria-describedby="m1-ends"
            className="mt-0.5"
          />
        </RadioGroup>
      </>,
    );

    const radio = screen.getByRole('radio', { name: 'Press 1' });
    // The error summary links to the field's id, so the link lands on the radio itself.
    expect(radio.id).toBe('field-plants');
    expect(radio.getAttribute('aria-describedby')).toBe('m1-ends');
    expect(radio.className.split(' ').at(-1)).toBe('mt-0.5');
  });
});
