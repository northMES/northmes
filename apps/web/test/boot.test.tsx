// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bootWeb } from '../src/boot/index.ts';
import { themeStorageKey } from '../src/ui/lib/theme.ts';
import { expectLogo } from './product-logo.ts';

vi.mock('../src/app.tsx', () => {
  throw new Error('private module detail');
});

const indexHtml = readFileSync(join(import.meta.dirname, '..', 'index.html'), 'utf8');

/** The classic script that index.html's head runs before the first paint. */
const themeBootPath = '/src/boot/theme-boot.js';

/** Runs the theme script as the browser does when it reaches its tag in the head. */
function runThemeBoot(): void {
  new Function(readFileSync(join(import.meta.dirname, '..', themeBootPath), 'utf8'))();
}

const pageOrigin = 'https://web.northmes.test';

/**
 * The markup of index.html's head or body in an inert template, since happy-dom would fetch the
 * stylesheet that a parsed document links.
 */
function indexHtmlPart(part: 'head' | 'body'): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = new RegExp(`<${part}>([\\s\\S]*)</${part}>`).exec(indexHtml)?.[1] ?? '';
  return template.content;
}

/** Puts index.html's body in the document, as the browser shows it before any script runs. */
function loadIndexHtml(): HTMLElement {
  const body = indexHtmlPart('body');
  // The entry script is what the tests call; the document only shows the markup.
  for (const script of body.querySelectorAll('script')) script.remove();
  document.title = indexHtmlPart('head').querySelector('title')?.textContent ?? '';
  document.body.replaceChildren(body);
  return document.getElementById('root') as HTMLElement;
}

/** Boots the web in index.html with this fetch; the app is a heading once it starts. */
async function boot(fetch: (url: string) => Promise<Response>) {
  const root = loadIndexHtml();
  const reload = vi.fn();
  await act(() =>
    bootWeb(root, {
      fetch,
      origin: pageOrigin,
      app: ({ apiUrl }) => <h1>NorthMES at {apiUrl}</h1>,
      reload,
      retryAfterMs: 20,
    }),
  );
  return { root, reload };
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  delete document.documentElement.dataset.theme;
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('the boot page', () => {
  it('E04-S02 announces an app import failure and correlates it with a masked diagnostic', async () => {
    const root = loadIndexHtml();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await import('../src/main.tsx');
    await within(root).findByRole('heading', { name: 'Could not start NorthMES' });
    expect(within(root).getByRole('main').hasAttribute('aria-busy')).toBe(false);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Reload'));
    const id = root.textContent?.match(/Correlation id: ([\da-f-]{36})/)?.[1];
    expect(id).toBeTruthy();
    expect(log.mock.calls).toEqual([['web.start_failed', 'app', 'Error', id]]);
    expect(document.body.textContent).not.toContain('private module detail');
  });

  it('E04-S02 index.html shows Loading NorthMES in a busy main before any script runs, with the skip link first and the polite region outside #root (BO1)', () => {
    const root = loadIndexHtml();

    expect(document.title).toBe('Loading · NorthMES');
    const main = within(root).getByRole('main');
    expect(main.getAttribute('aria-busy')).toBe('true');
    expect(within(main).getByRole('heading', { level: 1, name: 'Loading NorthMES' })).toBeDefined();
    expect(main.textContent).toContain('Starting NorthMES in this browser.');
    const [first] = within(root).getAllByRole('link');
    expect(first?.textContent).toBe('Skip to main content');
    expect(root.contains(document.getElementById('announcer-polite'))).toBe(false);
  });

  it('E04-S02 the banner of the boot page and of NorthMES could not start shows the NorthMES logo, the light file in the light theme and the on-dark file in the dark theme (BO1, BO3)', async () => {
    const bootBanner = within(loadIndexHtml()).getByRole('banner');
    expectLogo(bootBanner);
    expect(bootBanner.textContent?.trim()).toBe('');

    const { root } = await boot(async () => new Response('', { status: 500 }));
    await within(root).findByRole('heading', { name: 'NorthMES could not start' });
    expectLogo(within(root).getByRole('banner'));
  });

  it('E04-S02 the spinner of the boot page is 16 px even before the stylesheet applies (BO1)', () => {
    const root = loadIndexHtml();

    const spinner = within(root).getByRole('main').querySelector('svg');
    expect(spinner?.getAttribute('width')).toBe('16');
    expect(spinner?.getAttribute('height')).toBe('16');
  });

  it("E04-S02 index.html's head links the stylesheet and runs the theme script, a classic script, before the app script (BO1, BO2)", () => {
    const head = indexHtmlPart('head');

    const sheet = head.querySelector('link[rel="stylesheet"]');
    expect(sheet?.getAttribute('href')).toBe('/src/styles/app.css');
    expect(sheet?.hasAttribute('media')).toBe(false);
    // A classic script without async or defer runs before the page paints; a module waits.
    const theme = head.querySelector(`script[src="${themeBootPath}"]`);
    expect(theme).not.toBeNull();
    expect(theme?.hasAttribute('type')).toBe(false);
    expect(theme?.hasAttribute('async') || theme?.hasAttribute('defer')).toBe(false);
    // The app's module comes after it, in the body.
    expect(head.querySelector('script[type="module"]')).toBeNull();
    const app = indexHtmlPart('body').querySelector('script[src="/src/main.tsx"]');
    expect(app?.getAttribute('type')).toBe('module');
  });

  it("E04-S02 index.html's head carries the csp-nonce meta tag with no nonce, so UI SDK adds its CSS as constructed style sheets, which style-src 'self' does not block (ADR 0094)", () => {
    const head = indexHtmlPart('head');

    const tags = head.querySelectorAll('meta[property="csp-nonce"]');
    expect(tags).toHaveLength(1);
    // UI SDK appends a <style> element unless the tag is there with an empty nonce.
    expect(tags[0]?.hasAttribute('nonce')).toBe(false);
  });

  it.each(['dark', 'light'] as const)(
    'E04-S02 the theme script sets the stored %s theme on the html element (BO2)',
    (theme) => {
      localStorage.setItem(themeStorageKey, theme);

      runThemeBoot();

      expect(document.documentElement.dataset.theme).toBe(theme);
    },
  );

  it.each([
    ['no stored choice', undefined],
    ['an unknown stored value', 'sepia'],
  ])(
    'E04-S02 with %s the theme script sets nothing, so the page follows the system (BO1)',
    (_, stored) => {
      if (stored !== undefined) localStorage.setItem(themeStorageKey, stored);

      runThemeBoot();

      expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    },
  );

  it('E04-S02 before the stylesheet arrives, the blank page already follows the system theme, and the build leaves the theme script to its own plugin (BO1, BO2)', () => {
    const head = indexHtmlPart('head');

    const scheme = head.querySelector('meta[name="color-scheme"]');
    expect(scheme?.getAttribute('content')).toBe('light dark');
    const sheet = head.querySelector('link[rel="stylesheet"]');
    expect(
      scheme !== null &&
        sheet !== null &&
        Boolean(scheme.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    // Vite cannot bundle a classic script; vite-ignore keeps its HTML step from warning on it.
    expect(head.querySelector(`script[src="${themeBootPath}"]`)?.hasAttribute('vite-ignore')).toBe(
      true,
    );
  });

  it('E04-S02 the theme script sets nothing and does not fail when storage is blocked (BO1)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    expect(runThemeBoot).not.toThrow();
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });

  it('E04-S02 once config.json loads, the app replaces the boot page', async () => {
    await boot(async () => Response.json({ apiUrl: 'https://api.northmes.test' }));

    expect(
      await screen.findByRole('heading', { name: 'NorthMES at https://api.northmes.test' }),
    ).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Loading NorthMES' })).toBeNull();
  });

  it('E04-S02 a server error at boot shows NorthMES could not start in a card with Reload page, announced once and with nothing focused (BO3)', async () => {
    const user = userEvent.setup();
    const { root, reload } = await boot(async () => new Response('', { status: 500 }));

    const main = within(root).getByRole('main');
    expect(
      within(main).getByRole('heading', { level: 1, name: 'NorthMES could not start' }),
    ).toBeDefined();
    expect(main.getAttribute('aria-busy')).toBeNull();
    expect(main.textContent).toContain(
      'The server sent an error when this browser asked for its settings, so no page can open.',
    );
    expect(main.textContent).toContain('Reload to try again.');
    expect(main.textContent).not.toContain('config.json');
    expect(document.title).toBe('NorthMES could not start · NorthMES');
    expect(document.activeElement).toBe(document.body);
    await waitFor(() =>
      expect(document.getElementById('announcer-polite')?.textContent).toBe(
        'NorthMES could not start.',
      ),
    );
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Skip to main content');
    await user.click(within(main).getByRole('button', { name: 'Reload page' }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('E04-S02 an invalid config.json shows the same card, never the raw reason', async () => {
    const { root } = await boot(async () => Response.json({ apiUrl: '/api' }));

    const main = within(root).getByRole('main');
    expect(within(main).getByRole('heading', { name: 'NorthMES could not start' })).toBeDefined();
    expect(main.textContent).not.toContain('apiUrl');
  });

  it('E04-S02 no answer at boot says NorthMES did not answer, tries again by itself, and opens NorthMES once it answers (BO6)', async () => {
    const fetch = vi
      .fn<(url: string) => Promise<Response>>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValue(Response.json({ apiUrl: 'https://api.northmes.test' }));
    const { root } = await boot(fetch);

    const main = within(root).getByRole('main');
    expect(within(main).getByRole('heading', { name: 'NorthMES could not start' })).toBeDefined();
    expect(main.textContent).toContain(
      'NorthMES did not answer. It may be restarting, or this browser cannot reach the server.',
    );
    expect(main.textContent).toContain(
      'This page tries again every 10 seconds and opens NorthMES when it answers.',
    );
    expect(within(main).getByRole('button', { name: 'Reload page' })).toBeDefined();
    expect(
      await screen.findByRole('heading', { name: 'NorthMES at https://api.northmes.test' }),
    ).toBeDefined();
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
