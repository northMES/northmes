// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { checkRuleset } from './check-ruleset.mjs';

const actions = 15368;

function jobs(...names: string[]) {
  return Object.fromEntries(names.map((name) => [name.replaceAll(' ', '-'), { name }]));
}

const workflows = [
  {
    file: 'ci.yml',
    jobs: jobs('lint', 'typecheck', 'build', 'test', 'react doctor', 'e2e', 'cla', 'gate'),
  },
  {
    file: 'pr.yml',
    jobs: jobs(
      'pull request',
      'pr title',
      'linked issue',
      'pr security',
      'pr docs',
      'pr tests',
      'openapi diff',
      'pr gate',
    ),
  },
  { file: 'risk.yml', jobs: jobs('risk gate', 'risk label') },
  { file: 'supply-chain.yml', jobs: jobs('license gate', 'dependency audit') },
  { file: 'codeql.yml', jobs: jobs('codeql') },
];

const requiredNames = [
  'lint',
  'typecheck',
  'build',
  'test',
  'react doctor',
  'gate',
  'pr title',
  'linked issue',
  'pr security',
  'pr docs',
  'pr tests',
  'pr gate',
  'risk gate',
  'license gate',
  'dependency audit',
  'codeql',
];

type Check = { context: string; integration_id?: number };

const mergeQueue = {
  type: 'merge_queue',
  parameters: {
    merge_method: 'SQUASH',
    grouping_strategy: 'ALLGREEN',
    max_entries_to_build: 5,
    max_entries_to_merge: 5,
    min_entries_to_merge: 1,
    min_entries_to_merge_wait_minutes: 5,
    check_response_timeout_minutes: 60,
  },
};

const review = {
  type: 'pull_request',
  parameters: {
    required_approving_review_count: 1,
    require_code_owner_review: true,
    dismiss_stale_reviews_on_push: true,
    required_review_thread_resolution: true,
  },
};

function ruleset(checks: Check[], queue: object | null = mergeQueue, strict = false) {
  return {
    id: 24515911,
    name: 'main',
    enforcement: 'active',
    conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
    rules: [
      { type: 'deletion' },
      review,
      ...(queue === null ? [] : [queue]),
      {
        type: 'required_status_checks',
        parameters: {
          strict_required_status_checks_policy: strict,
          required_status_checks: checks,
        },
      },
    ],
  };
}

const matching: Check[] = requiredNames.map((context) => ({ context, integration_id: actions }));

describe('check-ruleset', () => {
  it('ADR0099 rejects a ruleset that allows unresolved conversations', () => {
    const base = ruleset(matching);
    const rules = base.rules.map((rule) =>
      rule.type === 'pull_request'
        ? { ...review, parameters: { ...review.parameters, required_review_thread_resolution: false } }
        : rule,
    );
    expect(checkRuleset({ ...base, rules }, workflows)).toEqual([
      expect.stringContaining('conversation'),
    ]);
  });

  it('requires current code owner approval independently of the workflow jobs', () => {
    const base = ruleset(matching);
    const otherRules = base.rules.filter((rule) => rule.type !== 'pull_request');
    for (const parameters of [
      { ...review.parameters, required_approving_review_count: 0 },
      { ...review.parameters, required_approving_review_count: 2 },
      { ...review.parameters, require_code_owner_review: false },
      { ...review.parameters, dismiss_stale_reviews_on_push: false },
      undefined,
    ]) {
      const rules = parameters ? [...otherRules, { ...review, parameters }] : otherRules;
      expect(checkRuleset({ ...base, rules }, workflows)).toEqual([
        expect.stringContaining('code owner'),
      ]);
    }
  });

  it('a ruleset that requires every job of the workflows from its app passes', () => {
    expect(checkRuleset(ruleset(matching), workflows)).toEqual([]);
  });

  it('a ruleset that does not require test fails naming test', () => {
    const problems = checkRuleset(
      ruleset(matching.filter(({ context }) => context !== 'test')),
      workflows,
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"test"');
    expect(problems[0]).toContain('ci.yml');
  });

  it('a required check that no job reports any more fails as stale, naming it', () => {
    const problems = checkRuleset(
      ruleset([...matching, { context: 'fresh worktree', integration_id: actions }]),
      workflows,
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/stale/);
    expect(problems[0]).toContain('"fresh worktree"');
  });

  it('a required check from another app, or from any app, fails naming the check and the app', () => {
    const problems = checkRuleset(
      ruleset(
        matching.map((check) =>
          check.context === 'lint'
            ? { context: 'lint', integration_id: 12345 }
            : check.context === 'pr gate'
              ? { context: 'pr gate' }
              : check,
        ),
      ),
      workflows,
    );

    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('"lint"');
    expect(problems[0]).toContain('12345');
    expect(problems[0]).toContain(String(actions));
    expect(problems[1]).toContain('"pr gate"');
    expect(problems[1]).toContain('any app');
  });

  it("ADR0093 CodeQL is the job codeql of codeql.yml, from GitHub Actions, and the check of code scanning's default setup is stale", () => {
    const problems = checkRuleset(
      ruleset(
        matching.map((check) =>
          check.context === 'codeql' ? { context: 'CodeQL', integration_id: 57789 } : check,
        ),
      ),
      workflows,
    );

    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('"codeql"');
    expect(problems[0]).toContain('codeql.yml');
    expect(problems[1]).toMatch(/stale/);
    expect(problems[1]).toContain('"CodeQL"');
  });

  it('cla, e2e, openapi diff, risk label and pull request may be required or not', () => {
    const optional = ['cla', 'e2e', 'openapi diff', 'risk label', 'pull request'].map(
      (context) => ({ context, integration_id: actions }),
    );

    expect(checkRuleset(ruleset([...matching, ...optional]), workflows)).toEqual([]);
  });

  it('a job without a name is required by its id', () => {
    const named = workflows.map((workflow) =>
      workflow.file === 'ci.yml'
        ? { ...workflow, jobs: { ...workflow.jobs, docs: { needs: 'lint' } } }
        : workflow,
    );

    const problems = checkRuleset(ruleset(matching), named);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"docs"');
  });

  it('ADR0093 a ruleset without a merge_queue rule fails naming it, and the strict policy is not asked for', () => {
    const problems = checkRuleset(ruleset(matching, null), workflows);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('merge_queue');
    expect(problems[0]).toContain('latest main');
  });

  it('ADR0093 a ruleset that keeps the strict policy next to the queue fails naming it', () => {
    const problems = checkRuleset(ruleset(matching, mergeQueue, true), workflows);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('strict_required_status_checks_policy');
    expect(problems[0]).toContain('merge queue');
  });

  it('ADR0093 a merge queue that merges a group on its last entry alone fails naming ALLGREEN', () => {
    const problems = checkRuleset(
      ruleset(matching, {
        ...mergeQueue,
        parameters: { ...mergeQueue.parameters, grouping_strategy: 'HEADGREEN' },
      }),
      workflows,
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('HEADGREEN');
    expect(problems[0]).toContain('ALLGREEN');
  });

  it('ADR0093 a merge queue that does not squash fails naming its method', () => {
    const problems = checkRuleset(
      ruleset(matching, {
        ...mergeQueue,
        parameters: { ...mergeQueue.parameters, merge_method: 'MERGE' },
      }),
      workflows,
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('MERGE');
    expect(problems[0]).toContain('SQUASH');
  });

  it('a ruleset that is not active fails naming its enforcement', () => {
    const problems = checkRuleset({ ...ruleset(matching), enforcement: 'evaluate' }, workflows);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('enforcement');
    expect(problems[0]).toContain('evaluate');
  });

  it('a ruleset that does not target the default branch fails naming its ref condition', () => {
    const problems = checkRuleset(
      {
        ...ruleset(matching),
        conditions: { ref_name: { include: ['refs/heads/release'], exclude: [] } },
      },
      workflows,
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('refs/heads/release');
  });

  it('a ruleset that excludes main fails naming its ref condition', () => {
    const problems = checkRuleset(
      {
        ...ruleset(matching),
        conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: ['refs/heads/main'] } },
      },
      workflows,
    );

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('refs/heads/main');
  });

  it('a ruleset without a required_status_checks rule fails', () => {
    const problems = checkRuleset({ ...ruleset(matching), rules: [mergeQueue, review] }, workflows);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('required_status_checks');
  });
});
