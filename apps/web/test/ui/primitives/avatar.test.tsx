// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, AvatarFallback, AvatarImage } from '../../../src/ui/primitives/avatar.tsx';

afterEach(cleanup);

// The shell's user menu renders an aria-hidden Avatar with initials in its fallback, beside the
// user's name, so the e2e specs never select the avatar itself.
describe('Avatar', () => {
  it("E04-S01 an avatar shows its fallback's initials, with the slots and default size its classes key on", () => {
    render(
      <Avatar data-testid="avatar">
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>,
    );

    const avatar = screen.getByTestId('avatar');
    expect(avatar.tagName).toBe('SPAN');
    expect(avatar.getAttribute('data-slot')).toBe('avatar');
    expect(avatar.getAttribute('data-size')).toBe('default');
    expect(avatar.className).toContain('group/avatar');

    const fallback = screen.getByText('AL');
    expect(fallback.getAttribute('data-slot')).toBe('avatar-fallback');
    expect(fallback.className).toContain('bg-muted');
  });

  it('E04-S01 an avatar carries the size it is given for the group-data-[size] variants', () => {
    render(
      <Avatar data-testid="avatar" size="sm">
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>,
    );

    expect(screen.getByTestId('avatar').getAttribute('data-size')).toBe('sm');
  });

  it("E04-S01 an aria-hidden avatar, as the user menu renders it, stays hidden and merges the caller's classes after its own", () => {
    render(
      <Avatar data-testid="avatar" aria-hidden className="size-8 rounded-lg after:rounded-lg">
        <AvatarFallback className="rounded-lg bg-secondary text-xs">AL</AvatarFallback>
      </Avatar>,
    );

    const avatar = screen.getByTestId('avatar');
    expect(avatar.getAttribute('aria-hidden')).toBe('true');
    expect(avatar.className.split(' ').slice(-3)).toEqual([
      'size-8',
      'rounded-lg',
      'after:rounded-lg',
    ]);
    // cn drops the fallback's own bg-muted for the caller's bg-secondary.
    const fallback = screen.getByText('AL');
    expect(fallback.className).toContain('bg-secondary');
    expect(fallback.className).not.toContain('bg-muted');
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
