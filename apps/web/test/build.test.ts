// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, defaultClientConditions, mergeConfig } from 'vite';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import config from '../vite.config.ts';
import { svgOf } from './svg-of.ts';

interface ManifestChunk {
  readonly file: string;
  readonly isEntry?: boolean;
  readonly isDynamicEntry?: boolean;
  readonly dynamicImports?: readonly string[];
  readonly css?: readonly string[];
}

/** Builds the web with its own vite.config.ts into a fresh folder and returns that folder. */
async function buildWeb() {
  const outDir = mkdtempSync(join(tmpdir(), 'northmes-web-'));
  onTestFinished(() => rmSync(outDir, { recursive: true, force: true }));
  // Vite keeps a NODE_ENV that is already set, and Vitest sets it to test.
  vi.stubEnv('NODE_ENV', 'production');
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  await build(
    mergeConfig(config({ command: 'build', mode: 'production' }), {
      root: fileURLToPath(new URL('../', import.meta.url)),
      configFile: false,
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true, manifest: true },
      // Workspace packages resolve to their source, as in every test (ADR 0058).
      resolve: { conditions: ['@northmes/source', ...defaultClientConditions] },
    }),
  );
  return outDir;
}

/**
 * The text of an SVG that the built index.html points at: a hashed file under /assets/, the one
 * folder of the build the server serves as files, or an SVG that Vite inlined as a data URL.
 */
function builtFileText(outDir: string, url: string): string {
  if (!url.startsWith('data:')) expect(url).toMatch(/^\/assets\/[\w-]+\.svg$/);
  return svgOf(url, outDir);
}

describe('the web build', () => {
  it("E02-S05 the web builds to static files with each module's screens in a chunk of their own", async () => {
    const outDir = await buildWeb();
    const manifest = JSON.parse(
      readFileSync(join(outDir, '.vite', 'manifest.json'), 'utf8'),
    ) as Record<string, ManifestChunk>;

    expect(existsSync(join(outDir, 'index.html'))).toBe(true);
    // config.json is the host's, so the build ships none.
    expect(existsSync(join(outDir, 'config.json'))).toBe(false);
    expect(manifest['index.html']?.isEntry).toBe(true);
    expect(manifest['index.html']?.dynamicImports).toContain('src/app.tsx');
    expect(manifest['src/app.tsx']?.dynamicImports).toContain('src/modules/planning/screens.ts');
    expect(manifest['src/modules/planning/screens.ts']?.isDynamicEntry).toBe(true);
  });

  it('E04-S01 the web build ships one stylesheet with the D1 tokens in both themes, the two-tone focus ring and self-hosted IBM Plex', async () => {
    const outDir = await buildWeb();
    const manifest = JSON.parse(
      readFileSync(join(outDir, '.vite', 'manifest.json'), 'utf8'),
    ) as Record<string, ManifestChunk>;
    const sheets = manifest['index.html']?.css ?? [];

    expect(sheets).toHaveLength(1);
    const css = readFileSync(join(outDir, sheets[0] as string), 'utf8');
    // Light on :root; dark when the system asks for it unless the page forces light, or when the
    // page forces dark.
    expect(css).toMatch(/--background:\s*oklch\((?:98\.5%|0?\.985) 0?\.002 250\)/);
    expect(css).toMatch(/--background:\s*oklch\((?:20\.5%|0?\.205) 0?\.005 250\)/);
    expect(css).toMatch(/@media\s*\(prefers-color-scheme:\s*dark\)/);
    expect(css).toMatch(/data-theme=["']?light/);
    expect(css).toMatch(/data-theme=["']?dark/);
    // The D1 focus ring: a 2 px outline in --focus-outline around a 2 px band in --focus-ring.
    expect(css).toMatch(/outline:\s*2px solid var\(--focus-outline\)/);
    expect(css).toMatch(/box-shadow:\s*0 0 0 2px var\(--focus-ring\)/);
    // Both families come from files in the build, never from a CDN.
    for (const family of ['IBM Plex Sans', 'IBM Plex Mono']) {
      expect(css).toContain(`font-family:${family}`);
    }
    const fontUrls = [...css.matchAll(/url\(([^)]+\.woff2)\)/g)].map(([, url]) => url as string);
    expect(fontUrls.length).toBeGreaterThan(0);
    for (const url of fontUrls) {
      expect(url).not.toMatch(/^(https?:)?\/\//);
      expect(existsSync(join(outDir, url.replace(/^\//, '')))).toBe(true);
    }
  });

  it("E04-S02 the built index.html links the stylesheet in its head and runs the theme script there before the app's module (BO1, BO2)", async () => {
    const outDir = await buildWeb();
    const manifest = JSON.parse(
      readFileSync(join(outDir, '.vite', 'manifest.json'), 'utf8'),
    ) as Record<string, ManifestChunk>;
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    // Tag and attribute names are case-insensitive in HTML, so the patterns are too.
    const head = html.slice(0, html.search(/<\/head\s*>/i));
    const tags = [...head.matchAll(/<(link|script)\b[^>]*>/gi)].map(([tag]) => tag);
    const attribute = (tag: string, name: string) =>
      new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1];

    // A stylesheet in the head with no media query holds the first paint until it has loaded.
    const [sheet] = manifest['index.html']?.css ?? [];
    const sheetTag = tags.find(
      (tag) => attribute(tag, 'rel') === 'stylesheet' && attribute(tag, 'href') === `/${sheet}`,
    );
    expect(sheetTag).toBeDefined();
    expect(attribute(sheetTag as string, 'media')).toBeUndefined();

    // The theme script is a classic script, which runs where the parser meets it, from the hashed
    // assets, the only files the server serves besides index.html. It comes before every module.
    const themeAt = tags.findIndex((tag) =>
      /^\/assets\/theme-boot-[\w-]+\.js$/.test(attribute(tag, 'src') ?? ''),
    );
    expect(themeAt).toBeGreaterThanOrEqual(0);
    const theme = tags[themeAt] as string;
    expect(attribute(theme, 'type')).toBeUndefined();
    expect(theme).not.toMatch(/\s(async|defer)\b/i);
    const modules = tags.flatMap((tag, at) =>
      /^<script/i.test(tag) && attribute(tag, 'type') === 'module' ? [at] : [],
    );
    expect(modules.length).toBeGreaterThan(0);
    expect(themeAt).toBeLessThan(Math.min(...modules));
    expect(readFileSync(join(outDir, attribute(theme, 'src') as string), 'utf8')).toBe(
      readFileSync(new URL('../src/boot/theme-boot.js', import.meta.url), 'utf8'),
    );

    // The boot page's classes and the page's colours are in that stylesheet.
    const css = readFileSync(join(outDir, sheet as string), 'utf8');
    expect(css).toContain('.sr-only');
    expect(css).toContain('.animate-spin');
    expect(css).toMatch(/body\{background-color:var\(--background\);color:var\(--foreground\)\}/);
  });

  it("E04-S02 the built index.html keeps the csp-nonce meta tag with no nonce in its head, so UI SDK adds no <style> element that style-src 'self' would block (ADR 0094)", async () => {
    const outDir = await buildWeb();
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const head = html.slice(0, html.search(/<\/head\s*>/i));

    const tags = [...head.matchAll(/<meta\b[^>]*\bproperty="csp-nonce"[^>]*>/gi)].map(
      ([tag]) => tag,
    );
    expect(tags).toHaveLength(1);
    expect(tags[0]).not.toMatch(/\snonce=/i);
  });

  it('E04-S02 the built index.html names the dark NorthMES icon as the favicon and shows the logo on the boot page, from files the server serves (BO1)', async () => {
    const outDir = await buildWeb();
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const head = html.slice(0, html.search(/<\/head\s*>/i));
    const icons = [...head.matchAll(/<link\b[^>]*\brel="icon"[^>]*>/gi)].map(([tag]) => tag);
    expect(icons).toHaveLength(1);
    const icon = icons[0] as string;
    expect(icon).toMatch(/\stype="image\/svg\+xml"/);
    // The dark tile, the one icon that reads on light and dark browser tabs alike.
    const iconSvg = builtFileText(outDir, /\shref="([^"]*)"/.exec(icon)?.[1] ?? '');
    expect(iconSvg).toMatch(/fill=["']#1f2022["']/);
    expect(iconSvg).not.toMatch(/<script/i);

    const header = /<header\b[\s\S]*?<\/header>/i.exec(html)?.[0] ?? '';
    const sources = [...header.matchAll(/<img\b[^>]*\ssrc="([^"]*)"/gi)].map(([, src]) => src);
    expect(sources).toHaveLength(2);
    const [light, dark] = sources.map((src) => builtFileText(outDir, src as string));
    // The name in dark text on the light theme, in light text on the dark one.
    expect(light).toMatch(/fill=["']#1f2022["']/);
    expect(dark).toMatch(/fill=["']#ececec["']/);
  });
});
