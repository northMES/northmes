// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// Keeps each module's code behind its public api. A module's code lives in apps/<app>/src/modules/<id>,
// such as apps/web/src/modules/planning. A file there may import another module only through that
// module's public api: in apps/backend, its public-api.ts (ADR 0070); in apps/web, its folder, its
// index file or its api file (api.ts or api/index.ts). An import of any other file of another module
// is a finding that names the importing file, its line and the import.
//
// Only relative imports can reach another module's files; a package name goes through the package's
// exports. Static, type-only and dynamic imports, re-exports and require calls all count.
//
// test/meta/module-boundaries.test.ts runs the scan over the files `git ls-files` lists, so pnpm
// check fails on a finding.

import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';
import ts from 'typescript';

/**
 * @typedef {{ path: string, text: string }} SourceFile
 * @typedef {{ path: string, line: number, imported: string }} Finding
 */

/** TypeScript and JavaScript sources, the files the TypeScript parser reads. */
const sourceExtension = /\.[cm]?[jt]sx?$/;
const appPath = /^apps\/(backend|web)\//;
const alternatives = /\{[^{}]*,[^{}]*\}/;

/** @param {string} pattern @param {(path: string) => boolean} forbidden */
function matchesAlternative(pattern, forbidden) {
  if (!pattern.includes('/') || !pattern.includes('{')) return forbidden(pattern);
  const pending = [pattern];
  // Keep the repository check bounded. Require simpler globs beyond this budget.
  let budget = 256;
  while (pending.length) {
    const name = pending.pop() ?? '';
    const group = alternatives.exec(name);
    if (!group) {
      if (forbidden(name)) return true;
      continue;
    }
    const prefix = name.slice(0, group.index);
    const suffix = name.slice(group.index + group[0].length);
    for (const choice of group[0].slice(1, -1).split(',')) {
      if (--budget < 0) return true;
      pending.push(prefix + choice + suffix);
    }
  }
  return false;
}

// Check literals as well as imports: a file URL or a glob can read the other app's
// sources without importing them. Only the backend may read the web build.
/** @param {SourceFile} file @returns {Finding[]} */
function appReferences({ path, text }) {
  const app = appPath.exec(path)?.[1];
  if (!app) return [];
  const other = app === 'backend' ? 'web' : 'backend';
  if (!text.includes(other) && !text.includes('\\') && !/\{[\w./-]*,/.test(text)) return [];
  const manifest = path.endsWith('/package.json');
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  /** @type {Finding[]} */
  const findings = [];

  /** @param {string} imported @param {number} pos @param {boolean} isImport */
  function check(imported, pos, isImport) {
    const name = imported.replace(/^(?:workspace|npm|file|link):/, '').replaceAll('\\', '/');
    if (matchesAlternative(name, (candidate) => forbidden(candidate, isImport))) {
      findings.push({ path, line: source.getLineAndCharacterOfPosition(pos).line + 1, imported });
    }
  }

  /** @param {string} name @param {boolean} isImport */
  function forbidden(name, isImport) {
    const pkg = `@northmes/${other}`;
    const target = name.startsWith('.')
      ? posix.join(posix.dirname(path), name)
      : posix.normalize(name.replace(/^\/+/, ''));
    const folder = `apps/${other}`;
    if (name !== pkg && !name.startsWith(`${pkg}/`) && !name.startsWith(`${pkg}@`)) {
      if (target !== folder && !target.startsWith(`${folder}/`)) return false;
      if (!isImport && other === 'web' && /^apps\/web\/dist(?:\/|$)/.test(target)) return false;
    }
    return true;
  }

  /** @param {ts.Node} node @param {boolean} [isImport] */
  function visit(node, isImport = manifest) {
    // The entire module specifier is an import, even inside a path builder.
    if (
      ts.isCallExpression(node) &&
      ['import', 'require', 'require.resolve'].includes(node.expression.getText(source))
    ) {
      for (const [index, arg] of node.arguments.entries()) visit(arg, index === 0);
      return;
    }
    // Combine consecutive literal segments after a base such as import.meta.dirname.
    if (
      ts.isCallExpression(node) &&
      /^(?:path\.)?(?:join|resolve)$/.test(node.expression.getText(source))
    ) {
      const parts = [];
      for (const arg of node.arguments) {
        if (ts.isStringLiteralLike(arg)) {
          parts.push(arg.text);
        } else {
          if (parts.length) check(parts.join('/'), node.getStart(source), isImport);
          parts.length = 0;
          visit(arg, isImport);
        }
      }
      if (parts.length) check(parts.join('/'), node.getStart(source), isImport);
      return;
    }
    if (ts.isTemplateExpression(node) && !node.head.text) {
      const first = node.templateSpans[0];
      if (
        first &&
        ['import.meta.dirname', '__dirname'].includes(first.expression.getText(source))
      ) {
        const suffix = first.literal.text;
        if (suffix.startsWith('/')) {
          const relative = suffix.startsWith('/../') ? suffix.slice(1) : `.${suffix}`;
          check(relative, node.getStart(source), isImport);
        }
      }
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node)) {
      const parent = node.parent;
      const staticImport =
        ts.isImportDeclaration(parent) ||
        ts.isExportDeclaration(parent) ||
        ts.isExternalModuleReference(parent) ||
        ts.isLiteralTypeNode(parent);
      check(node.text, node.getStart(source), isImport || staticImport);
    }
    ts.forEachChild(node, (child) => visit(child, isImport));
  }
  visit(source);
  for (const ref of [...source.referencedFiles, ...source.typeReferenceDirectives]) {
    check(ref.fileName, ref.pos, true);
  }
  return findings;
}

/** A path in a module's folder: the folder, then the path below it, if any. */
const modulePath = /^(apps\/[^/]+\/src\/modules\/[^/]+)(?:\/(.*))?$/;

/** The paths below a backend module's folder that make up its public api. */
const backendPublicApi = /^public-api(?:\.[cm]?[jt]sx?)?$/;

/** The paths below a web module's folder that make up its public api. */
const webPublicApi = /^(?:(?:index|api|api\/index)(?:\.[cm]?[jt]sx?)?)?$/;

/**
 * Whether a path below the folder of a module is part of that module's public api.
 * @param {string} folder The module's folder, such as apps/backend/src/modules/core.
 * @param {string} below The path below it, empty for the folder itself.
 */
function isPublicApi(folder, below) {
  const publicApi = folder.startsWith('apps/backend/') ? backendPublicApi : webPublicApi;
  return publicApi.test(below);
}

/**
 * The findings of files, each a file's path relative to the repository root and its text.
 * @param {readonly SourceFile[]} files
 * @returns {Finding[]}
 */
export function scan(files) {
  /** @type {Finding[]} */
  const findings = [];
  for (const { path, text } of files) {
    findings.push(...appReferences({ path, text }));
    const own = modulePath.exec(path)?.[1];
    if (!sourceExtension.test(path) || own === undefined) continue;
    const lineStarts = ts.computeLineStarts(text);
    for (const { fileName, pos } of ts.preProcessFile(text, true, true).importedFiles) {
      if (!/^\.\.?(\/|$)/.test(fileName)) continue;
      const target = modulePath.exec(posix.join(posix.dirname(path), fileName));
      if (target === null || target[1] === own || isPublicApi(target[1], target[2] ?? '')) {
        continue;
      }
      // The app boundary already reports cross-app imports, including public APIs.
      const app = appPath.exec(path)?.[1];
      const targetApp = appPath.exec(target[1])?.[1];
      if (app && targetApp && app !== targetApp) continue;
      const line = ts.computeLineAndCharacterOfPosition(lineStarts, pos).line + 1;
      findings.push({ path, line, imported: fileName });
    }
  }
  return findings;
}

/**
 * Reads app sources and package manifests among the files `git ls-files` lists in the
 * repository that holds `cwd`, with paths relative to its top level. git runs without the GIT_*
 * variables of a hook, so it reads the repository that holds `cwd`.
 * @param {string} cwd
 * @returns {SourceFile[]}
 */
export function trackedModuleFiles(cwd) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  /** @param {string[]} args */
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8', env, maxBuffer: 64 << 20 });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
    }
    return result.stdout;
  };
  const top = git('rev-parse', '--show-toplevel').trim();
  return git('-C', top, 'ls-files', '-z', 'apps')
    .split('\0')
    .filter(
      (path) =>
        ((sourceExtension.test(path) && (appPath.test(path) || modulePath.test(path))) ||
          (appPath.test(path) && path.endsWith('/package.json'))) &&
        statSync(join(top, path), { throwIfNoEntry: false })?.isFile(),
    )
    .map((path) => ({ path, text: readFileSync(join(top, path), 'utf8') }));
}
