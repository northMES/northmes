// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from '../../../src/ui/primitives/checkbox.tsx';
import { Field } from '../../../src/ui/primitives/field.tsx';
import { Label } from '../../../src/ui/primitives/label.tsx';
import { dimmed } from '../../dimmed.ts';

afterEach(cleanup);

/** A checkbox controlled the way the screens control it: checked and onCheckedChange, named by a label. */
function Controlled({ onChange }: { onChange?: (checked: boolean) => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <>
      <Checkbox
        id="late"
        checked={checked}
        onCheckedChange={(next) => {
          onChange?.(next);
          setChecked(next);
        }}
      />
      <label htmlFor="late">With late lines</label>
    </>
  );
}

// The D1 look and the two-tone focus ring are read from computed style in e2e/design-rules.spec.ts.
describe('Checkbox', () => {
  it('E04-S01 a checkbox is named by its label, starts unchecked and toggles its checked state on a click', async () => {
    const user = userEvent.setup();
    render(<Checkbox aria-label="Show archived" />);

    const checkbox = screen.getByRole('checkbox', { name: 'Show archived' });
    expect(checkbox.getAttribute('aria-checked')).toBe('false');

    await user.click(checkbox);

    expect(checkbox.getAttribute('aria-checked')).toBe('true');
  });

  it('E04-S01 a controlled checkbox is named by the label that points at its id, and a click on the label checks it with a boolean', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);

    const checkbox = screen.getByRole('checkbox', { name: 'With late lines' });
    await user.click(screen.getByText('With late lines'));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(checkbox.getAttribute('aria-checked')).toBe('true');
  });

  it('E04-S01 Space toggles a focused checkbox on and off', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Controlled onChange={onChange} />);

    await user.tab();
    const checkbox = screen.getByRole('checkbox', { name: 'With late lines' });
    expect(document.activeElement).toBe(checkbox);

    await user.keyboard(' ');
    expect(checkbox.getAttribute('aria-checked')).toBe('true');
    await user.keyboard(' ');
    expect(checkbox.getAttribute('aria-checked')).toBe('false');
    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });

  it('E04-S01 a checkbox carries data-checked or data-unchecked for its classes, and shows its check only while checked', () => {
    const { rerender } = render(<Checkbox aria-label="Keep" checked={false} />);

    const checkbox = screen.getByRole('checkbox', { name: 'Keep' });
    expect(checkbox.getAttribute('data-slot')).toBe('checkbox');
    expect(checkbox.hasAttribute('data-unchecked')).toBe(true);
    expect(checkbox.hasAttribute('data-checked')).toBe(false);
    expect(checkbox.querySelector('[data-slot="checkbox-indicator"] svg')).toBeNull();

    rerender(<Checkbox aria-label="Keep" checked />);

    expect(checkbox.hasAttribute('data-checked')).toBe(true);
    expect(checkbox.hasAttribute('data-unchecked')).toBe(false);
    expect(checkbox.querySelector('[data-slot="checkbox-indicator"] svg')).not.toBeNull();
  });

  it('E04-S01 a disabled checkbox carries data-disabled, is skipped by Tab and ignores a click', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(
      <>
        <button type="button">Before</button>
        <Checkbox aria-label="Plant" disabled onCheckedChange={onCheckedChange} />
        <button type="button">After</button>
      </>,
    );

    const checkbox = screen.getByRole('checkbox', { name: 'Plant' });
    expect(checkbox.hasAttribute('data-disabled')).toBe(true);

    await user.click(checkbox);

    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(checkbox.getAttribute('aria-checked')).toBe('false');

    screen.getByRole('button', { name: 'Before' }).focus();
    await user.tab();

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));
  });

  // Base UI's checkbox was a span, which never matched :disabled, so a disabled checkbox dimmed
  // only inside a Field, through the disabled input there, and the label after it never dimmed.
  // UI SDK's checkbox is a disabled button; the look stays the same.
  it('E04-S01 a disabled checkbox dims only inside a Field, and the label after it does not dim, as on Base UI', () => {
    render(
      <>
        <div>
          <Checkbox id="alone" disabled />
          <Label htmlFor="alone">Alone</Label>
        </div>
        <Field orientation="horizontal">
          <Checkbox id="in-field" disabled />
          <Label htmlFor="in-field">In a field</Label>
        </Field>
      </>,
    );

    expect(dimmed(screen.getByRole('checkbox', { name: 'Alone' }))).toBe(false);
    expect(dimmed(screen.getByText('Alone'))).toBe(false);
    expect(dimmed(screen.getByRole('checkbox', { name: 'In a field' }))).toBe(true);
    expect(dimmed(screen.getByText('In a field'))).toBe(false);
  });

  it("E04-S01 a checkbox takes the caller's labelledby, describedby and invalid state, as the permission checklist passes them", () => {
    render(
      <>
        <Checkbox
          id="permissions.order.read"
          className="mt-0.5"
          checked={false}
          onCheckedChange={() => undefined}
          aria-labelledby="line"
          aria-describedby="reason"
          aria-invalid
        />
        <span id="line">Read orders</span>
        <span id="reason">Refused by your role</span>
      </>,
    );

    const checkbox = screen.getByRole('checkbox', { name: 'Read orders' });
    expect(checkbox.getAttribute('aria-describedby')).toBe('reason');
    expect(checkbox.getAttribute('aria-invalid')).toBe('true');
    // The error summary links to the field's id, so the link lands on the checkbox itself.
    expect(checkbox.id).toBe('permissions.order.read');
    const classes = checkbox.className.split(' ');
    expect(classes).toContain('data-checked:bg-primary');
    expect(classes.at(-1)).toBe('mt-0.5');
  });
});
