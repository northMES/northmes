// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Lock } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import { IconMark } from '../../../src/ui/components/icon-mark/index.ts';

afterEach(cleanup);

const reason = 'The ERP sent this value. Change it in the ERP.';

describe('IconMark (#728, #729)', () => {
  it('#728 names the mark by its label, hides its icon from assistive technology and keeps the reason closed', () => {
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    const mark = screen.getByRole('button', { name: 'From the ERP' });
    expect(mark.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByText(reason)).toBeNull();
  });

  it('#728 opens its label and reason on a mouse click', async () => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    await user.click(screen.getByRole('button', { name: 'From the ERP' }));

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain(reason);
  });

  it('#728 opens its label and reason on Enter, for keyboard users', async () => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'From the ERP' }));
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain(reason);
  });

  it('#728 opens its label and reason on a tap, for touch users', async () => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    await user.pointer({
      keys: '[TouchA]',
      target: screen.getByRole('button', { name: 'From the ERP' }),
    });

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain(reason);
  });

  it('#728 opens its label and reason on hover', async () => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    await user.hover(screen.getByRole('button', { name: 'From the ERP' }));

    expect(await screen.findByText(reason)).toBeTruthy();
  });

  it.each([undefined, null, ''])('#728 with the reason %p opens its label alone', async (none) => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="Fixed" reason={none} />);

    await user.click(screen.getByRole('button', { name: 'Fixed' }));

    const dialog = await screen.findByRole('dialog', { name: 'Fixed' });
    expect(dialog.getAttribute('aria-describedby')).toBeNull();
  });

  it('#729 D1 sets data-mark-tone, which the design-rules spec ties to the tone colour', () => {
    render(<IconMark icon={Lock} tone="warning" label="Created by the import" />);

    expect(
      screen
        .getByRole('button', { name: 'Created by the import' })
        .getAttribute('data-mark-tone'),
    ).toBe('warning');
  });
});
