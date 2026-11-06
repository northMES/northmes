// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Lock } from 'lucide-react';
import { afterEach, describe, expect, it } from 'vitest';
import { IconMark } from '../../../src/ui/components/icon-mark/index.ts';

afterEach(cleanup);

const reason = 'The next import sets this value. Change it in the ERP.';

describe('IconMark', () => {
  it('shows the icon only and names the mark by its label for assistive technology', () => {
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    const mark = screen.getByRole('button', { name: 'From the ERP' });
    expect(mark.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByText(reason)).toBeNull();
  });

  it('opens its label and reason on a click or a tap, for keyboard and touch users', async () => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    await user.click(screen.getByRole('button', { name: 'From the ERP' }));

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain(reason);
  });

  it('opens its label and reason on hover', async () => {
    const user = userEvent.setup();
    render(<IconMark icon={Lock} label="From the ERP" reason={reason} />);

    await user.hover(screen.getByRole('button', { name: 'From the ERP' }));

    expect(await screen.findByText(reason)).toBeTruthy();
  });

  it('colours the icon by its tone, so a warning mark stands out from a neutral one', () => {
    render(<IconMark icon={Lock} tone="warning" label="Created by the import" />);

    expect(
      screen.getByRole('button', { name: 'Created by the import' }).getAttribute('data-tone'),
    ).toBe('warning');
  });
});
