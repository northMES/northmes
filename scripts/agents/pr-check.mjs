// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The pre-open check of a pull request (#976): `pnpm agent:pr-check <title> <body file> [<base>]`
// checks the title, linked issue, security, docs, tests and validation impact (ADR 0099).
// Fetch first: the local diff uses the merge base, while CI checks the merge commit.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { checkLinkedIssue } from '../ci/linked-issue.mjs';
import { checkPrDocs, docsPathsFile } from '../ci/pr-docs.mjs';
import { checkPrSecurity } from '../ci/pr-security.mjs';
import { checkPrTests } from '../ci/pr-tests.mjs';
import { checkTitle } from '../ci/pr-title.mjs';
import { parseNameStatus, section } from '../ci/pull-request.mjs';

// The validation impacts ADR 0051 rule 18 names.
const impacts = new Set([
  'none',
  'ui only',
  'records',
  'security',
  'calculation',
  'data migration',
]);

/** The values the Validation impact section's first line names. */
function impactValues(body) {
  const text = section(body, 'Validation impact')?.split(/\r?\n/)[0]?.trim() ?? '';
  return (text.split(/[:(]/)[0] ?? '')
    .split(',')
    .map((value) => value.replace(/^[-*_\s]+|[.*_`\s]+$/g, '').toLowerCase());
}

/**
 * @param {{ title: string, body: string, changes: readonly { status: string, path: string, from?: string }[], docsPaths: string }} pull
 * @returns {{ problems: { check: string, message: string }[] }}
 */
export function checkPullRequest({ title, body, changes, docsPaths }) {
  const pull = { title, body, author: 'northmes-agent', headRef: 'a-branch', fromFork: false };
  const results = [
    ['pr title', checkTitle(title)],
    ['linked issue', checkLinkedIssue(pull)],
    ['pr security', checkPrSecurity(pull)],
    ['pr docs', checkPrDocs({ ...pull, changes, docsPaths })],
    ['pr tests', checkPrTests({ ...pull, changes })],
  ];
  const problems = results
    .filter(([, result]) => !result.ok)
    .map(([check, result]) => ({ check, message: result.message }));
  if (!impactValues(body).every((value) => impacts.has(value))) {
    problems.push({
      check: 'pr body',
      message: section(body, 'Validation impact')
        ? 'Start Validation impact with none, UI only, records, security, calculation or data migration (ADR 0051 rule 18).'
        : 'The pull request has no Validation impact section.',
    });
  }
  return { problems };
}

export function report({ problems }) {
  if (problems.length === 0) return 'Pull request checks passed.';
  const lines = problems.map(({ check, message }) => `${check}: ${message}`);
  return lines.join('\n');
}

/** A file's text at the base. */
function atBase(file, base) {
  return execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8' });
}

/**
 * The docs paths as PR / pr docs reads them from the merge commit: the branch's copy when the
 * branch changes the file, and the base's otherwise.
 */
function docsPathsAs(base, changes) {
  const changed = changes.some(
    ({ path, from }) => path === docsPathsFile || from === docsPathsFile,
  );
  return changed ? readFileSync(docsPathsFile, 'utf8') : atBase(docsPathsFile, base);
}

if (import.meta.main) {
  const [title, bodyFile, base = 'origin/main'] = process.argv.slice(2);
  if (!title || !bodyFile) {
    console.error('Usage: pnpm agent:pr-check <title> <body file> [<base>]');
    process.exit(2);
  }
  let result;
  try {
    const changes = parseNameStatus(
      execFileSync('git', ['diff', '-z', '--name-status', '-M', `${base}...HEAD`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
    result = checkPullRequest({
      title,
      body: readFileSync(bodyFile, 'utf8'),
      changes,
      docsPaths: docsPathsAs(base, changes),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Could not read the pull request: ${message.split('\n')[0]}`);
    console.error('Usage: pnpm agent:pr-check <title> <body file> [<base>]');
    process.exit(2);
  }
  console.log(report(result));
  if (result.problems.length > 0) process.exitCode = 1;
}
