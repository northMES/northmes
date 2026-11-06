// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { fromTheErp, ReadOnlyMark } from '../../../src/ui/components/read-only-mark/index.ts';

afterEach(cleanup);

describe('ReadOnlyMark (the lock on a value the person cannot change here)', () => {
  it('names why the value is read-only, with the lock as its only visible part', () => {
    render(<ReadOnlyMark label="Fixed" />);

    const mark = screen.getByRole('button', { name: 'Fixed' });
    expect(mark.getAttribute('data-tone')).toBe('neutral');
    expect(mark.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says for a value from the ERP that the import sets it and where to change it', async () => {
    const user = userEvent.setup();
    render(<ReadOnlyMark {...fromTheErp} />);

    await user.click(screen.getByRole('button', { name: 'From the ERP' }));

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain('The next import sets this value. Change it in the ERP.');
  });
});
