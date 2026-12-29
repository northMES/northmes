// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef, useEffect, useState } from 'react';
import { Controller } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { useZodForm, type ZodForm } from '../../../src/ui/lib/use-zod-form.ts';
import { Input } from '../../../src/ui/primitives/input.tsx';
import { InputGroup, InputGroupInput } from '../../../src/ui/primitives/input-group.tsx';
import { SidebarInput } from '../../../src/ui/primitives/sidebar.tsx';

afterEach(cleanup);

const schema = z.object({ name: z.string().min(1), code: z.string() });

/** A form the way the screens build one: useZodForm, register for one field, Controller for another. */
function ArticleForm({
  onSave,
  expose,
}: {
  onSave: (values: z.output<typeof schema>) => void;
  expose?: (form: ZodForm<typeof schema>) => void;
}) {
  const form = useZodForm(schema, { defaultValues: { name: 'Bracket', code: 'B-1' } });
  useEffect(() => {
    expose?.(form);
  }, [expose, form]);
  return (
    <form aria-label="Article" onSubmit={form.handleSubmit(onSave)}>
      <label htmlFor="name">Name</label>
      <Input id="name" {...form.register('name')} />
      <Controller
        control={form.control}
        name="code"
        render={({ field }) => <Input aria-label="Code" {...field} />}
      />
      <button type="submit">Save</button>
    </form>
  );
}

describe('Input', () => {
  it('E04-S01 a registered field shows its default value, and what the user types reaches the submit', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<ArticleForm onSave={onSave} />);

    const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    expect(name.value).toBe('Bracket');
    await user.clear(name);
    await user.type(name, 'Hinge');
    const code = screen.getByRole('textbox', { name: 'Code' }) as HTMLInputElement;
    await user.clear(code);
    await user.type(code, 'H-2');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).toEqual({ name: 'Hinge', code: 'H-2' });
    expect(name.value).toBe('Hinge');
    expect(code.value).toBe('H-2');
  });

  it("E04-S01 the form's reset and setValue write into registered and controlled fields", () => {
    let form: ZodForm<typeof schema> | undefined;
    render(
      <ArticleForm
        onSave={() => undefined}
        expose={(f) => {
          form = f;
        }}
      />,
    );
    const name = screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    const code = screen.getByRole('textbox', { name: 'Code' }) as HTMLInputElement;

    act(() => form?.setValue('name', 'Clamp'));
    expect(name.value).toBe('Clamp');

    act(() => form?.reset({ name: 'Plate', code: 'P-9' }));
    expect(name.value).toBe('Plate');
    expect(code.value).toBe('P-9');
  });

  it('E04-S01 a controlled input, as the search field and the password step keep one, reports each change through onChange', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function Search() {
      const [text, setText] = useState('');
      return (
        <Input
          type="search"
          aria-label="Search orders"
          value={text}
          onChange={(event) => {
            onChange(event.target.value);
            setText(event.target.value);
          }}
        />
      );
    }
    render(<Search />);

    const search = screen.getByRole('searchbox', { name: 'Search orders' }) as HTMLInputElement;
    await user.type(search, 'O-1');

    expect(onChange.mock.calls).toEqual([['O'], ['O-'], ['O-1']]);
    expect(search.value).toBe('O-1');
  });

  it("E04-S01 an input keeps the caller's id, name, type, invalid state, description and read-only state", () => {
    render(
      <>
        <Input
          id="field-code"
          name="code"
          type="email"
          aria-label="Email"
          aria-invalid
          aria-describedby="code-error code-hint"
        />
        <Input aria-label="Password" readOnly aria-readonly value="Xk-42" />
      </>,
    );

    const email = screen.getByRole('textbox', { name: 'Email' });
    expect(email.id).toBe('field-code');
    expect(email.getAttribute('name')).toBe('code');
    expect(email.getAttribute('type')).toBe('email');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(email.getAttribute('aria-describedby')).toBe('code-error code-hint');
    const password = screen.getByRole('textbox', { name: 'Password' }) as HTMLInputElement;
    expect(password.readOnly).toBe(true);
    expect(password.value).toBe('Xk-42');
    expect(password.getAttribute('aria-readonly')).toBe('true');
  });

  it('E04-S01 an input carries its slot, and a disabled input the disabled attribute its classes key on', () => {
    render(<Input aria-label="Plant" disabled />);

    const input = screen.getByRole('textbox', { name: 'Plant' });
    expect(input.getAttribute('data-slot')).toBe('input');
    expect(input.hasAttribute('disabled')).toBe(true);
  });

  it("E04-S01 the input group's control and the sidebar input keep their own slots, which the group's focus ring keys on", () => {
    render(
      <>
        <InputGroup>
          <InputGroupInput aria-label="Search widgets" />
        </InputGroup>
        <SidebarInput aria-label="Filter navigation" />
      </>,
    );

    expect(screen.getByRole('textbox', { name: 'Search widgets' }).getAttribute('data-slot')).toBe(
      'input-group-control',
    );
    const sidebar = screen.getByRole('textbox', { name: 'Filter navigation' });
    expect(sidebar.getAttribute('data-slot')).toBe('sidebar-input');
    expect(sidebar.getAttribute('data-sidebar')).toBe('input');
  });

  it('E04-S01 a ref reaches the input element, as register and the search field use it', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} aria-label="Quantity" />);

    expect(ref.current).toBe(screen.getByRole('textbox', { name: 'Quantity' }));
  });

  it('E04-S01 an input named by aria-label alone gets no id, so it cannot clash with a label elsewhere', () => {
    render(<Input aria-label="Quantity" />);

    expect(screen.getByRole('textbox', { name: 'Quantity' }).hasAttribute('id')).toBe(false);
  });

  it('E04-S01 a value or defaultValue of null, as untyped data can hand over, shows an empty field and not the word null', () => {
    const empty = null as unknown as string;
    render(
      <>
        <Input aria-label="Note" value={empty} onChange={() => undefined} />
        <Input aria-label="Remark" defaultValue={empty} />
      </>,
    );

    expect((screen.getByRole('textbox', { name: 'Note' }) as HTMLInputElement).value).toBe('');
    expect((screen.getByRole('textbox', { name: 'Remark' }) as HTMLInputElement).value).toBe('');
  });
});
