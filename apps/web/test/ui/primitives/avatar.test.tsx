// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, AvatarFallback, AvatarImage } from '../../../src/ui/primitives/avatar.tsx';

afterEach(cleanup);

// The shell's user menu renders an aria-hidden Avatar with initials in its fallback, beside the
// user's name, so the e2e specs never select the avatar itself.
describe('Avatar', () => {
  it("E04-S01 an avatar shows its fallback's initials, with the slots and default size its classes key on, its fallback in its own slot", () => {
    render(
      <Avatar data-testid="avatar">
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>,
    );

    const avatar = screen.getByTestId('avatar');
    expect(avatar.tagName).toBe('SPAN');
    expect(avatar.getAttribute('data-slot')).toBe('avatar');
    expect(avatar.getAttribute('data-size')).toBe('default');

    const fallback = screen.getByText('AL');
    expect(fallback.getAttribute('data-slot')).toBe('avatar-fallback');
  });

  it('E04-S01 an avatar carries the size it is given for the group-data-[size] variants', () => {
    render(
      <Avatar data-testid="avatar" size="sm">
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>,
    );

    expect(screen.getByTestId('avatar').getAttribute('data-size')).toBe('sm');
  });

  it('E04-S01 the account avatar stays hidden from screen readers and keeps caller styles on both slots', () => {
    render(
      <Avatar data-testid="avatar" aria-hidden className="account-avatar">
        <AvatarFallback className="account-initials">AL</AvatarFallback>
      </Avatar>,
    );

    const avatar = screen.getByTestId('avatar');
    expect(avatar.getAttribute('aria-hidden')).toBe('true');
    expect(avatar.classList.contains('account-avatar')).toBe(true);
    expect(screen.getByText('AL').classList.contains('account-initials')).toBe(true);
  });

  it('E04-S01 an avatar keeps showing its fallback while its image has not loaded', () => {
    render(
      <Avatar>
        <AvatarImage src="/avatar.png" alt="Ada Lovelace" />
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>,
    );

    expect(screen.getByText('AL')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Ada Lovelace' })).toBeNull();
  });
});
