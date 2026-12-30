// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SplitJobDialog } from '../../../src/modules/planning/screens/gantt/split-job-dialog.tsx';

afterEach(cleanup);

it('keeps a positive remainder even when two quantities round to the same floating point number', async () => {
  const add = vi.fn();
  render(
    <SplitJobDialog number="42.10" quantity="999999999999.999999" onAdd={add} onClose={vi.fn()} />,
  );
  const user = userEvent.setup();
  const field = screen.getByLabelText('Quantity for new job');
  const submit = screen.getByRole('button', { name: 'Add to draft' });
  await user.type(field, '999999999999.999999');
  expect(submit.hasAttribute('disabled')).toBe(true);
  await user.keyboard('{Backspace}8');
  expect(screen.getByText('Remaining on 42.10: 0.000001')).toBeTruthy();
  await user.keyboard('{Enter}');
  expect(add).toHaveBeenCalledWith('999999999999.999998');
});
