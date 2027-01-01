// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('../src/cli.ts');
  vi.resetModules();
});

it.each(['native', 'incomplete'])('starts the CLI with %s Temporal on the host', async (host) => {
  const native = globalThis.Temporal;
  if (host === 'incomplete') vi.stubGlobal('Temporal', { ZonedDateTime: class {} });

  const started = vi.fn();
  vi.doMock('../src/cli.ts', async () => {
    const { resolveLocalDateTime } = await import('@northmes/planning-domain');
    const gap = resolveLocalDateTime('Europe/Stockholm', '2027-03-28T02:30');
    const transition = globalThis.Temporal.ZonedDateTime.prototype.getTimeZoneTransition;
    return { cli: () => started(transition, gap) };
  });
  await import('../src/main.ts');

  expect(started).toHaveBeenCalledWith(expect.any(Function), Date.UTC(2027, 2, 28, 1));
  if (host === 'native') expect(globalThis.Temporal).toBe(native);
  else expect(globalThis.Temporal).not.toBe(native);
});
