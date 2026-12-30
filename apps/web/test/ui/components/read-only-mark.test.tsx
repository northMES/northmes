// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { fromTheErp, ReadOnlyMark } from '../../../src/ui/components/read-only-mark/index.ts';

afterEach(cleanup);

describe('ReadOnlyMark (#728, the lock icon on a value the person cannot change here)', () => {
  it('#728 names the read-only mark by why the value is read-only and draws the lock icon in the neutral tone', () => {
    render(<ReadOnlyMark label="Fixed" />);

    const mark = screen.getByRole('button', { name: 'Fixed' });
    expect(mark.getAttribute('data-mark-tone')).toBe('neutral');
    expect(mark.querySelector('svg')?.classList.contains('lucide-lock')).toBe(true);
  });

  it('#728 says for a value from the ERP where to change it', async () => {
    const user = userEvent.setup();
    render(<ReadOnlyMark {...fromTheErp} />);

    await user.click(screen.getByRole('button', { name: 'From the ERP' }));

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain('The ERP sent this value. Change it in the ERP.');
  });
});
