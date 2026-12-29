// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Avatar, AvatarFallback, AvatarImage } from '../../../src/ui/primitives/avatar.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// The shell's user menu renders an aria-hidden Avatar with initials in its fallback, beside the
// user's name, so the e2e specs never select the avatar itself.
describe('Avatar', () => {
  it('#1019 shows initials while a replacement image is pending', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    const picture = (src: string) => (
      <Avatar>
        <AvatarImage src={src} alt="Profile" />
        <AvatarFallback>AL</AvatarFallback>
      </Avatar>
    );
    const { rerender } = render(picture('/a.png'));
    fireEvent.load(screen.getByAltText('Profile'));
    expect(screen.queryByText('AL')).toBeNull();
    rerender(picture('/b.png'));
    await act(async () => {});
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('AL')).toBeTruthy();
    fireEvent.load(screen.getByAltText('Profile'));
    expect(screen.getByRole('img').getAttribute('src')).toBe('/b.png');
    expect(screen.queryByText('AL')).toBeNull();
  });

  it('#1019 changing the delay after mount cannot hide initials indefinitely', async () => {
    vi.useFakeTimers();
    const initials = (delay: number) => (
      <Avatar>
        <AvatarFallback delay={delay}>AL</AvatarFallback>
      </Avatar>
    );
    const { rerender } = render(initials(0));
    await act(async () => {});
    expect(screen.getByText('AL')).toBeTruthy();
    rerender(initials(600));
    await act(async () => {});
    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByText('AL')).toBeTruthy();
  });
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
