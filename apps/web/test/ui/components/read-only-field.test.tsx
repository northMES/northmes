// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ReadOnlyField } from '../../../src/ui/components/read-only-field/index.ts';

afterEach(cleanup);

describe('ReadOnlyField (design #686 PO5, #688 MA4)', () => {
  it('#686 PO5 names a read-only input by its label, describes it by its hint and marks why with the read-only mark', () => {
    render(
      <ReadOnlyField
        label="Code"
        value="CNC1"
        tag="From the ERP"
        hint="The ERP's machine code identifies the machine."
      />,
    );

    const input = screen.getByLabelText('Code') as HTMLInputElement;
    expect(input.value).toBe('CNC1');
    expect(input.readOnly).toBe(true);
    expect(input.getAttribute('aria-readonly')).toBe('true');
    expect(input.getAttribute('aria-describedby')).not.toBeNull();
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      "The ERP's machine code identifies the machine.",
    );
    expect(screen.getByRole('button', { name: 'From the ERP' })).toBeTruthy();
  });

  it('#686 PO5 the read-only mark opens its reason, which the caller passes', async () => {
    const user = userEvent.setup();
    render(
      <ReadOnlyField
        label="Article"
        value="Gear blank 32"
        tag="From the ERP"
        reason="The ERP sent this value. Change it in the ERP."
        hint="The import sets the article."
      />,
    );

    await user.click(screen.getByRole('button', { name: 'From the ERP' }));

    const dialog = await screen.findByRole('dialog', { name: 'From the ERP' });
    expect(dialog.textContent).toContain('The ERP sent this value. Change it in the ERP.');
  });
});
