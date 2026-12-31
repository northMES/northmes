// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { useSyncExternalStore } from 'react';

/** The D1 themes; the dark variant of theme.css reads data-theme on the html element. */
export type Theme = 'light' | 'dark';

/**
 * The key of the viewer's choice in localStorage, kept per browser. src/boot/theme-boot.js reads it
 * before the first paint, and boot.test.tsx checks that the two agree.
 */
export const themeStorageKey = 'northmes-theme';

/** The theme the viewer chose before, or undefined when there is none or storage is blocked. */
export function storedTheme(): Theme | undefined {
  try {
    const value = localStorage.getItem(themeStorageKey);
    return value === 'light' || value === 'dark' ? value : undefined;
  } catch {
    return undefined;
  }
}

const systemScheme =
  typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;

function systemTheme(): Theme {
  return systemScheme?.matches ? 'dark' : 'light';
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  const running = new Set(document.getAnimations?.());
  root.dataset.theme = theme;
  // Resolve the new palette before paint. Otherwise text can keep the previous theme's
  // color while its background has already switched. Leave layout and motion alone.
  for (const animation of document.getAnimations?.() ?? []) {
    if (
      animation instanceof CSSTransition &&
      !running.has(animation) &&
      /color$|^(fill|stroke|box-shadow|text-shadow)$/.test(animation.transitionProperty)
    ) {
      animation.finish();
    }
  }
}

function onSchemeChange(): void {
  applyTheme(systemTheme());
}

function applyViewerTheme(theme: Theme): void {
  systemScheme?.removeEventListener('change', onSchemeChange);
  applyTheme(theme);
}

/** Once the app starts, pin the current scheme so CSS cannot switch ahead of the change event. */
export function followSystemTheme(): void {
  if (!systemScheme || storedTheme() !== undefined) return;
  document.documentElement.dataset.theme = systemTheme();
  systemScheme.addEventListener('change', onSchemeChange);
}

/**
 * Sets the theme the viewer chose before on the html element when the shell mounts, as
 * src/boot/theme-boot.js does before the first paint.
 */
export function applyStoredTheme(): void {
  const theme = storedTheme();
  if (theme !== undefined) applyViewerTheme(theme);
}

function setTheme(next: Theme): void {
  applyViewerTheme(next);
  try {
    localStorage.setItem(themeStorageKey, next);
  } catch {
    // A private window or blocked site data keeps the theme for this page only.
  }
}

function displayedTheme(): Theme {
  const theme = document.documentElement.dataset.theme;
  return theme === 'light' || theme === 'dark' ? theme : systemTheme();
}

function observeTheme(notify: () => void): () => void {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

/** Keep the open menu's checked item in sync with the theme on screen. */
export function useTheme(): readonly [Theme, (theme: Theme) => void] {
  return [useSyncExternalStore(observeTheme, displayedTheme), setTheme];
}
