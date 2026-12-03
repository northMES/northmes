// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../src/ui/primitives/tabs.tsx';

afterEach(cleanup);

const views = [
  { value: 'general', label: 'General', text: 'Username s.nyberg' },
  { value: 'access', label: 'Access', text: 'Shift lead at Plant A' },
  { value: 'history', label: 'History', text: 'Created on 3 March' },
];

/** Tabs controlled the way the record pages and the dashboard control them. */
function Record({
  onChange,
  activateOnFocus,
  disabled,
}: {
  onChange?: (value: string) => void;
  activateOnFocus?: boolean;
  disabled?: string;
}) {
  const [value, setValue] = useState('general');
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        onChange?.(next);
        setValue(String(next));
      }}
    >
      <TabsList
        variant="line"
        aria-label="Sara Nyberg"
        activateOnFocus={activateOnFocus}
        className="max-w-full flex-wrap"
      >
        {views.map((view) => (
          <TabsTrigger
            key={view.value}
            value={view.value}
            disabled={view.value === disabled}
            className="min-h-(--nm-target-min) px-3 text-muted-foreground data-active:text-foreground"
          >
            {view.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {views.map((view) => (
        <TabsContent key={view.value} value={view.value} className="flex flex-col gap-4">
          {view.text}
        </TabsContent>
      ))}
    </Tabs>
  );
}

// The classes key on data-orientation (data-horizontal), data-variant and data-active.
describe('Tabs', () => {
  it('E04-S01 a tablist is named by its label, the open tab is selected and its panel is labelled by it', () => {
    render(<Record />);

    expect(screen.getByRole('tablist', { name: 'Sara Nyberg' })).toBeDefined();
    const general = screen.getByRole('tab', { name: 'General' });
    expect(general.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Access' }).getAttribute('aria-selected')).toBe('false');
    const panel = screen.getByRole('tabpanel', { name: 'General' });
    expect(panel.textContent).toBe('Username s.nyberg');
    expect(general.getAttribute('aria-controls')).toBe(panel.id);
    expect(screen.queryByText('Shift lead at Plant A')).toBeNull();
  });

  it('E04-S01 each part keeps its slot, the root and the list their orientation, and the list its variant', () => {
    render(<Record />);

    const list = screen.getByRole('tablist', { name: 'Sara Nyberg' });
    const root = list.parentElement;
    expect(root?.getAttribute('data-slot')).toBe('tabs');
    expect(root?.getAttribute('data-orientation')).toBe('horizontal');
    expect(list.getAttribute('data-slot')).toBe('tabs-list');
    expect(list.getAttribute('data-variant')).toBe('line');
    expect(list.getAttribute('data-orientation')).toBe('horizontal');
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('data-slot')).toBe(
      'tabs-trigger',
    );
    expect(screen.getByRole('tabpanel', { name: 'General' }).getAttribute('data-slot')).toBe(
      'tabs-content',
    );
  });

  it('E04-S01 only the open tab carries data-active, which follows a click, and the change reports the value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} />);

    const general = screen.getByRole('tab', { name: 'General' });
    const access = screen.getByRole('tab', { name: 'Access' });
    expect(general.hasAttribute('data-active')).toBe(true);
    expect(access.hasAttribute('data-active')).toBe(false);

    await user.click(access);

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith('access');
    expect(access.hasAttribute('data-active')).toBe(true);
    expect(general.hasAttribute('data-active')).toBe(false);
    expect(screen.getByRole('tabpanel', { name: 'Access' }).textContent).toBe(
      'Shift lead at Plant A',
    );
  });

  it('E04-S01 Tab enters the list at the open tab', async () => {
    const user = userEvent.setup();
    render(<Record />);

    await user.tab();

    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'General' }));
  });

  it('E04-S01 with activateOnFocus off, ArrowRight and ArrowLeft move focus and wrap without opening a tab', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} activateOnFocus={false} />);

    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Access' }));
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'History' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('E04-S01 with activateOnFocus off, Home and End move focus to the first and last tab without opening it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} activateOnFocus={false} />);

    await user.tab();
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'History' }));
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'General' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('E04-S01 with activateOnFocus off, Enter opens the focused tab and focus stays on it', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} activateOnFocus={false} />);

    await user.tab();
    await user.keyboard('{End}{Enter}');

    const history = screen.getByRole('tab', { name: 'History' });
    expect(onChange).toHaveBeenLastCalledWith('history');
    expect(history.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(history);
  });

  it('E04-S01 with activateOnFocus off, Space opens the focused tab', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} activateOnFocus={false} />);

    await user.tab();
    await user.keyboard('{ArrowRight} ');

    expect(onChange).toHaveBeenLastCalledWith('access');
    expect(screen.getByRole('tab', { name: 'Access' }).getAttribute('aria-selected')).toBe('true');
  });

  it('E04-S01 the list opens nothing on an arrow key when activateOnFocus is left out, as with Base UI', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} />);

    await user.tab();
    await user.keyboard('{ArrowRight}');

    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Access' }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('E04-S01 with activateOnFocus on, an arrow key opens the tab it moves to', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} activateOnFocus />);

    await user.tab();
    await user.keyboard('{ArrowRight}');

    expect(onChange).toHaveBeenLastCalledWith('access');
    expect(screen.getByRole('tab', { name: 'Access' }).getAttribute('aria-selected')).toBe('true');
  });

  it('E04-S01 a disabled tab carries data-disabled and a click leaves the open tab as it was', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Record onChange={onChange} disabled="access" />);

    const access = screen.getByRole('tab', { name: 'Access' });
    expect(access.hasAttribute('data-disabled')).toBe(true);
    expect(access.getAttribute('aria-disabled')).toBe('true');

    await user.click(access);

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('true');
  });

  it('E04-S01 the open panel is a tab stop of its own even when it holds a button, as with Base UI', async () => {
    const user = userEvent.setup();
    render(
      <Tabs defaultValue="general">
        <TabsList aria-label="Sara Nyberg">
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="access">Access</TabsTrigger>
        </TabsList>
        <TabsContent value="general">
          <button type="button">Reset password</button>
        </TabsContent>
        <TabsContent value="access">Shift lead at Plant A</TabsContent>
      </Tabs>,
    );

    await user.tab();
    await user.tab();

    expect(document.activeElement).toBe(screen.getByRole('tabpanel', { name: 'General' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset password' }));
  });

  it('E04-S01 the panel of the tab that closed leaves the page at once, also while something in it runs an endless animation', async () => {
    const user = userEvent.setup();
    // A skeleton's animate-pulse runs for ever; the panel must not wait for it to end.
    const endless = {
      playState: 'running',
      finished: new Promise<never>(() => undefined),
      effect: { getComputedTiming: () => ({ iterations: Number.POSITIVE_INFINITY }) },
      cancel: () => undefined,
    } as unknown as Animation;
    const getAnimations = vi
      .spyOn(Element.prototype, 'getAnimations')
      .mockImplementation(() => [endless]);
    try {
      render(<Record />);

      await user.click(screen.getByRole('tab', { name: 'Access' }));

      expect(screen.getByRole('tabpanel', { name: 'Access' })).toBeDefined();
      expect(screen.queryByRole('tabpanel', { name: 'General' })).toBeNull();
    } finally {
      getAnimations.mockRestore();
    }
  });

  it('E04-S01 tabs without panels, as the dashboard picker draws them, still report the chosen tab', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Tabs value="t1" onValueChange={onValueChange}>
        <TabsList variant="line" aria-label="Dashboard tabs" activateOnFocus={false}>
          <TabsTrigger value="t1">Company</TabsTrigger>
          <TabsTrigger value="t2">Mine</TabsTrigger>
        </TabsList>
      </Tabs>,
    );

    await user.click(screen.getByRole('tab', { name: 'Mine' }));

    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange.mock.calls[0]?.[0]).toBe('t2');
  });
});
