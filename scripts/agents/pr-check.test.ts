// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkPullRequest, report } from './pr-check.mjs';

const script = fileURLToPath(new URL('./pr-check.mjs', import.meta.url));

const docsPaths = '/apps/backend/src/graphql/ apps/docs/api.mdx';

const body = [
  '## What changes',
  'The board lists its rows by page.',
  '## Security',
  'None: the change reads rows the user may already see, through the same permission check.',
  '## Docs',
  'None: the diff touches no surface that .github/docs-paths maps.',
  '## Validation impact',
  'none',
  '## Blast radius',
  'A wrong page size shows fewer rows; a revert undoes it.',
  '## Checks',
  'pnpm check',
  '',
  'Closes #976',
].join('\n');

const title = 'feat(planning): the board lists its rows by page';
const changes = [
  { status: 'M', path: 'apps/web/src/modules/planning/board.tsx' },
  { status: 'M', path: 'apps/web/test/modules/planning/board.test.tsx' },
];

/** The body without one section: its heading and the lines up to the next heading. */
function without(heading: string): string {
  return body.replace(new RegExp(`## ${heading}\\n(?:(?!## ).*\\n?)*`), '');
}

describe('#976 the pre-open check runs the pull request checks on the local branch', () => {
  it('#976 a complete body on an ordinary change passes every check', () => {
    expect(checkPullRequest({ title, body, changes, docsPaths })).toEqual({
      problems: [],
    });
  });

  it('ADR0051 a missing Validation impact section fails body validation', () => {
    const result = checkPullRequest({
      title,
      body: without('Validation impact'),
      changes,
      docsPaths,
    });

    expect(result.problems.map(({ check }) => check)).toEqual(['pr body']);
    expect(result.problems[0]?.message).toContain('has no Validation impact section');
  });

  it('ADR0051 checks impact names and accepts records with a breaking title', () => {
    const prose = body.replace(
      '\nnone\n',
      '\nThe web move model refuses one more case. No server-side validation changes.\n',
    );
    const records = body.replace('\nnone\n', '\nrecords: the order list keeps one more column.\n');

    const unreadable = checkPullRequest({ title, body: prose, changes, docsPaths });
    const earned = checkPullRequest({
      title: title.replace('):', ')!:'),
      body: records,
      changes,
      docsPaths,
    });

    expect(unreadable.problems.map(({ check }) => check)).toEqual(['pr body']);
    expect(earned.problems).toEqual([]);
  });

  it('#976 a Validation impact of UI only with a reason after a colon passes', () => {
    const result = checkPullRequest({
      title,
      body: body.replace('\nnone\n', '\nUI only: the column order changes.\n'),
      changes,
      docsPaths,
    });

    expect(result).toEqual({ problems: [] });
  });

  it('#976 a missing Security section and a title that is no Conventional Commit are problems that name their check', () => {
    const result = checkPullRequest({
      title: 'Board rows by page',
      body: without('Security'),
      changes,
      docsPaths,
    });

    expect(result.problems.map(({ check }) => check)).toEqual(['pr title', 'pr security']);
    expect(result.problems[1]?.message).toContain('## Security');
  });

  it('#976 a Docs section that says none on a mapped surface without naming it is a problem', () => {
    const result = checkPullRequest({
      title,
      body,
      changes: [...changes, { status: 'M', path: 'apps/backend/src/graphql/schema.ts' }],
      docsPaths,
    });

    expect(result.problems.map(({ check }) => check)).toEqual(['pr docs']);
    expect(result.problems[0]?.message).toContain('apps/backend/src/graphql/');
  });

  it('#976 a feat that changes source and no test is a problem', () => {
    const result = checkPullRequest({
      title,
      body,
      changes: [changes[0] as never],
      docsPaths,
    });

    expect(result.problems.map(({ check }) => check)).toEqual(['pr tests']);
  });

  it('ADR0099 reports only the checks that need attention', () => {
    expect(report({ problems: [{ check: 'pr security', message: 'Missing section.' }] })).toBe(
      'pr security: Missing section.',
    );
    expect(report({ problems: [] })).toBe('Pull request checks passed.');
  });
});

const repositories: string[] = [];

afterEach(() => {
  for (const repository of repositories.splice(0)) rmSync(repository, { recursive: true });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
}

function write(repository: string, path: string, content: string) {
  mkdirSync(dirname(join(repository, path)), { recursive: true });
  writeFileSync(join(repository, path), content);
}

function commit(repository: string, message: string) {
  git(repository, 'add', '--all');
  git(repository, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-qm', message);
}

// A repository with a base branch, a branch with one commit on top, and the base moved on after
// the branch point, as origin/main moves while a session works.
function repositoryWith(
  change: (repository: string) => void,
  baseMovesOn?: (repository: string) => void,
) {
  const repository = mkdtempSync(join(tmpdir(), 'pr-check-'));
  repositories.push(repository);
  git(repository, 'init', '--quiet', '--initial-branch=base');
  write(repository, '.github/docs-paths', docsPaths);
  write(repository, 'apps/web/src/modules/planning/board.tsx', 'export const a = 1;\n');
  commit(repository, 'base');
  git(repository, 'checkout', '-q', '-b', 'branch');
  change(repository);
  commit(repository, 'branch');
  if (baseMovesOn) {
    git(repository, 'checkout', '-q', 'base');
    baseMovesOn(repository);
    commit(repository, 'base moves on');
    git(repository, 'checkout', '-q', 'branch');
  }
  write(repository, 'body.md', body);
  return repository;
}

function run(repository: string, ...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: repository,
    env: { PATH: process.env.PATH },
    encoding: 'utf8',
  });
}

describe('#976 pnpm agent:pr-check reads the branch as the checks would', () => {
  it('#976 a complete body on a branch that changes source and a test exits 0', () => {
    const repository = repositoryWith((repo) => {
      write(repo, 'apps/web/src/modules/planning/board.tsx', 'export const a = 2;\n');
      write(repo, 'apps/web/test/modules/planning/board.test.tsx', 'test\n');
    });

    const result = run(repository, title, 'body.md', 'base');

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe('Pull request checks passed.');
  });

  it('#976 a problem exits 1 with the check named, and the diff is the branch from the merge base, not from the moved base', () => {
    const repository = repositoryWith(
      (repo) => write(repo, 'apps/web/src/modules/planning/board.tsx', 'export const a = 2;\n'),
      (repo) => write(repo, 'apps/web/src/other.ts', 'export const b = 1;\n'),
    );

    const result = run(repository, title, 'body.md', 'base');

    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      'pr tests: The feat pull request changes source and no test: apps/web/src/modules/planning/board.tsx.',
    );
    expect(result.stdout).not.toContain('other.ts');
  });

  it("#976 the docs paths are the branch's copy when the branch changes them, as the merge commit carries it", () => {
    const repository = repositoryWith((repo) => {
      write(repo, 'apps/backend/src/http/x.ts', 'export const a = 1;\n');
      write(
        repo,
        '.github/docs-paths',
        `${docsPaths}\n/apps/backend/src/http/ apps/docs/install.mdx\n`,
      );
    });

    const result = run(repository, 'chore: x', 'body.md', 'base');

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('pr docs:');
    expect(result.stdout).toContain('apps/backend/src/http/');
  });

  it('#976 a missing body file or an unknown base exits 2 with a usage line, not a stack', () => {
    const repository = repositoryWith((repo) => write(repo, 'deploy/x.sh', 'echo\n'));

    const noBody = run(repository, title, 'missing.md', 'base');
    const noBase = run(repository, title, 'body.md', 'nowhere');
    const noArgs = run(repository);

    for (const result of [noBody, noBase, noArgs]) {
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('Usage: pnpm agent:pr-check');
      expect(result.stderr).not.toContain('    at ');
    }
  });
});
