// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assessRisk, checkRisk, summary } from './risk-gate.mjs';

const agent = 345317483; // northmes-agent
const maintainer = 24939000; // Krister-Johansson
const rabbit = 136622811; // coderabbitai[bot]

const riskPaths = [
  '# Paths where a wrong merge is expensive.',
  '/.github/',
  '**/migrations/**',
  '/apps/backend/src/modules/*/permissions.ts',
  '/package.json',
  'Dockerfile',
  '/apps/backend/src/db',
  '',
].join('\n');

function body(tier: string, validationImpact = 'None.') {
  return [
    '## What changes',
    'Fixes a typo.',
    '## Security',
    'None: documentation only.',
    '## Validation impact',
    validationImpact,
    '## Blast radius',
    'A reader sees the old wording until the next release.',
    '',
    `Tier: ${tier}`,
    '## Checks',
    'pnpm check',
  ].join('\n');
}

// An agent pull request that changes only the given files and declares the given tier.
function agentPull(files: string[], tier = 'low', validationImpact = 'None.') {
  return {
    riskPaths,
    files,
    body: body(tier, validationImpact),
    title: 'docs: fix a typo',
    authorId: agent,
    reviews: [],
    headSha: 'abc123',
  };
}

describe('risk gate', () => {
  it('an agent pull request that changes no high-risk path and declares a low tier is low', () => {
    const result = assessRisk(agentPull(['docs/guide/start.md']));

    expect(result.tier).toBe('low');
    expect(result.reasons).toEqual([]);
  });

  // The patterns follow .gitignore, as CODEOWNERS does: a leading slash anchors a pattern at the
  // root, a pattern with no slash matches at any depth, * stays within one folder, ** crosses
  // folders, and a pattern that names a folder covers everything below it.
  // A pattern with a space would never match, which would fail open, so the gate refuses it. So
  // does a pattern with ! or [, which CODEOWNERS does not support.
  it('a risk path with whitespace, ! or [ makes the gate throw', () => {
    for (const pattern of ['/deploy/ # note', '/deploy/ @owner', '!/docs/', '/docs/[ab].md']) {
      expect(
        () => assessRisk({ ...agentPull(['docs/a.md']), riskPaths: pattern }),
        pattern,
      ).toThrow(/risk-paths/);
    }
  });

  // CODEOWNERS: docs/* matches the files directly in docs and not the ones further down.
  it('a risk path that ends in /* matches the files directly in its folder only', () => {
    const pull = { ...agentPull([]), riskPaths: '/docs/security/*' };

    expect(assessRisk({ ...pull, files: ['docs/security/README.md'] }).tier).toBe('high');
    expect(assessRisk({ ...pull, files: ['docs/security/audits/2026.md'] }).tier).toBe('low');
  });

  it('a change to a high-risk path makes the pull request high, and the reason names the file', () => {
    const high = [
      '.github/workflows/ci.yml',
      'apps/backend/src/modules/core/migrations/0001_auth.sql',
      'examples/plugin-article-log/migrations/0001.sql',
      'apps/backend/src/modules/planning/permissions.ts',
      'package.json',
      'Dockerfile',
      'deploy/pg/Dockerfile',
      'apps/backend/src/db/scoped-database.ts',
    ];
    const low = [
      'docs/.github/notes.md',
      'apps/backend/src/modules/planning/core/permissions.ts',
      'packages/sdk/package.json',
      'apps/backend/src/dbx/pool.ts',
      'docs/migrations.md',
    ];

    for (const file of high) {
      const result = assessRisk(agentPull(['docs/guide/start.md', file]));

      expect(result.tier, file).toBe('high');
      expect(result.reasons, file).toEqual([`changes the high-risk path ${file}`]);
    }
    for (const file of low) {
      expect(assessRisk(agentPull([file])).tier, file).toBe('low');
    }
  });

  it('ADR0095 the title and impact describe the change but cannot decide approval', () => {
    const pull = {
      ...agentPull(['pnpm-lock.yaml'], 'high', 'Security: patch a dependency.'),
      title: 'fix(deps)!: patch a dependency',
    };
    expect(assessRisk(pull).ok).toBe(false);
    expect(
      assessRisk({
        ...pull,
        reviews: [{ userId: rabbit, state: 'APPROVED', commitId: pull.headSha }],
      }).ok,
    ).toBe(true);
  });

  it('a declared low tier does not lower a high-risk path', () => {
    const result = assessRisk(agentPull(['.github/CODEOWNERS'], 'low'));

    expect(result.tier).toBe('high');
  });

  // Only agent sessions fill the Blast radius section from a fresh-context review. Contributors,
  // Renovate, Dependabot and release-please go to the maintainer.
  it('a pull request that the machine user did not open is high', () => {
    const result = assessRisk({ ...agentPull(['docs/guide/start.md']), authorId: 29139614 });

    expect(result.tier).toBe('high');
    expect(result.reasons).toEqual(['was not opened by northmes-agent']);
  });

  describe('the gate', () => {
    const highPull = agentPull(['.github/CODEOWNERS']);

    function review(userId: number, state: string, commitId = highPull.headSha) {
      return { userId, state, commitId };
    }

    it('ADR0095 eligible changes need a current approval, never just a green check or comment', () => {
      const pull = agentPull(['apps/web/src/ui/primitives/dialog.tsx']);
      const approval = review(rabbit, 'APPROVED');
      const cases: [string, ReturnType<typeof review>[], boolean][] = [
        ['missing review', [], false],
        ['CodeRabbit comment', [review(rabbit, 'COMMENTED')], false],
        ['other account', [review(agent, 'APPROVED')], false],
        ['old commit', [review(rabbit, 'APPROVED', 'old')], false],
        ['dismissal', [approval, review(rabbit, 'DISMISSED')], false],
        ['CodeRabbit objects', [approval, review(rabbit, 'CHANGES_REQUESTED')], false],
        ['maintainer objects', [review(maintainer, 'CHANGES_REQUESTED'), approval], false],
        ['dismissed maintainer review', [review(maintainer, 'DISMISSED'), approval], false],
        ['bot approval', [approval], true],
        ['human fallback', [review(rabbit, 'COMMENTED'), review(maintainer, 'APPROVED')], true],
        [
          'open bot objection',
          [review(rabbit, 'CHANGES_REQUESTED'), review(maintainer, 'APPROVED')],
          false,
        ],
        [
          'dismissed bot objection',
          [review(rabbit, 'DISMISSED'), review(maintainer, 'APPROVED')],
          true,
        ],
      ];
      for (const [name, reviews, ok] of cases) {
        expect(assessRisk({ ...pull, reviews }).ok, name).toBe(ok);
      }
    });

    it('#1016 an early maintainer approval waits for CodeRabbit on this agent head on either tier', () => {
      const approval = review(maintainer, 'APPROVED');
      for (const pull of [highPull, agentPull(['guide.md'])]) {
        for (const prior of [
          [],
          [review(rabbit, 'COMMENTED', 'old')],
          [review(rabbit, 'PENDING')],
          [review(42, 'COMMENTED')],
        ]) {
          expect(assessRisk({ ...pull, reviews: [approval, ...prior] }).ok).toBe(false);
        }
        expect(assessRisk({ ...pull, reviews: [approval, review(rabbit, 'COMMENTED')] }).ok).toBe(
          true,
        );
        expect(assessRisk({ ...pull, authorId: 42, reviews: [approval] }).ok).toBe(true);
      }
    });

    it('ADR0095 CodeRabbit cannot approve protected paths or another author for the gate', () => {
      const reviews = [review(rabbit, 'APPROVED')];
      expect(assessRisk({ ...highPull, reviews }).ok).toBe(false);
      expect(assessRisk({ ...agentPull(['guide.md']), authorId: 42, reviews }).ok).toBe(false);
    });

    it('ADR0095 neither route can overrule an outstanding request for changes', () => {
      for (const user of [maintainer, rabbit]) {
        const pull = agentPull(['guide.md']);
        const reviews = [
          review(rabbit, 'COMMENTED'),
          review(42, 'CHANGES_REQUESTED'),
          review(42, 'COMMENTED'),
          review(user, 'APPROVED'),
        ];
        expect(assessRisk({ ...pull, reviews }).ok).toBe(false);
        expect(assessRisk({ ...pull, reviews: [...reviews, review(42, 'DISMISSED')] }).ok).toBe(
          true,
        );
      }
    });

    it('a high pull request passes only once the maintainer approved its head commit', () => {
      const cases: [string, ReturnType<typeof review>[], boolean][] = [
        ['no review', [], false],
        ['the maintainer approved the head commit', [review(maintainer, 'APPROVED')], true],
        [
          'the maintainer approved an older commit',
          [review(maintainer, 'APPROVED', 'old456')],
          false,
        ],
        ['another account approved', [review(agent, 'APPROVED')], false],
        [
          'the maintainer approved, then asked for changes',
          [review(maintainer, 'APPROVED'), review(maintainer, 'CHANGES_REQUESTED')],
          false,
        ],
        // GitHub records a dismissal as the state of the dismissed review itself.
        ['the approval was dismissed', [review(maintainer, 'DISMISSED')], false],
        // A dismissed request for changes does not bring an earlier approval back: the machine
        // user may dismiss reviews, so the maintainer approves again.
        [
          'the maintainer approved, asked for changes, and that request was dismissed',
          [review(maintainer, 'APPROVED'), review(maintainer, 'DISMISSED')],
          false,
        ],
        [
          'the maintainer approved, then commented',
          [review(maintainer, 'APPROVED'), review(maintainer, 'COMMENTED')],
          true,
        ],
      ];

      for (const [name, reviews, ok] of cases) {
        expect(
          assessRisk({ ...highPull, reviews: [review(rabbit, 'COMMENTED'), ...reviews] }).ok,
          name,
        ).toBe(ok);
      }
    });
  });

  describe('reading the pull request from GitHub', () => {
    const apiUrl = 'https://api.github.com';
    const repository = 'northMES/northmes';

    // GitHub's REST API as the check sees it: each route answers its JSON or text, and any other
    // path answers 404.
    function github(routes: Record<string, unknown>) {
      const requests: string[] = [];
      const fetch = async (url: string, init?: { headers?: Record<string, string> }) => {
        const path = url.slice(`${apiUrl}/`.length);
        requests.push(path);
        expect(init?.headers?.authorization).toBe('Bearer a-token');
        const answer = routes[path];
        if (answer === undefined) return new Response('{"message":"Not Found"}', { status: 404 });
        return new Response(typeof answer === 'string' ? answer : JSON.stringify(answer));
      };
      return { fetch, requests };
    }

    const pull = {
      number: 800,
      title: 'docs: move the guide',
      body: body('low'),
      user: { id: agent, login: 'northmes-agent' },
      head: { sha: 'abc123' },
      base: { repo: { default_branch: 'main' } },
      changed_files: 2,
    };

    function routes(overrides: Record<string, unknown> = {}) {
      return {
        [`repos/${repository}/pulls/800`]: pull,
        [`repos/${repository}/pulls/800/files?per_page=100&page=1`]: [
          { filename: 'docs/guide/start.md' },
          { filename: 'docs/guide/workflows.md', previous_filename: '.github/workflow-notes.md' },
        ],
        [`repos/${repository}/pulls/800/reviews?per_page=100&page=1`]: [],
        [`repos/${repository}/contents/.github/risk-paths?ref=main`]: riskPaths,
        ...overrides,
      };
    }

    async function check(answers: Record<string, unknown>) {
      const { fetch } = github(answers);
      return checkRisk({ fetch, apiUrl, repository, token: 'a-token', pullNumber: 800 });
    }

    // A rename out of a high-risk folder changes that folder too.
    it('reads the risk paths from the default branch and counts the old path of a renamed file', async () => {
      const result = await check(routes());

      expect(result.tier).toBe('high');
      expect(result.reasons).toEqual(['changes the high-risk path .github/workflow-notes.md']);
    });

    it("passes a high pull request on the maintainer's approval of its head commit", async () => {
      const result = await check(
        routes({
          [`repos/${repository}/pulls/800/reviews?per_page=100&page=1`]: [
            { user: { id: maintainer }, state: 'APPROVED', commit_id: 'abc123' },
            { user: { id: rabbit }, state: 'COMMENTED', commit_id: 'abc123' },
          ],
        }),
      );

      expect(result.ok).toBe(true);
    });

    it('#1016 only a bot quota reply after this head request permits maintainer fallback', async () => {
      const request = {
        user: { id: agent },
        created_at: '2026-12-15T20:00:00Z',
        updated_at: '2026-12-15T20:00:00Z',
        body: '@coderabbitai review\n\n<!-- northmes-review:abc123 -->',
      };
      const reply = {
        user: { id: rabbit },
        body: '<!-- coderabbit-ai-generated:v1 -->\n\n<!-- This is an auto-generated reply by CodeRabbit -->\nYour included review limit is currently reached under our [Fair Usage Limits Policy]',
      };
      const approval = { user: { id: maintainer }, state: 'APPROVED', commit_id: 'abc123' };
      const run = async (comments: unknown[], reviews: unknown[] = [approval]) =>
        (
          await check(
            routes({
              [`repos/${repository}/pulls/800/reviews?per_page=100&page=1`]: reviews,
              [`repos/${repository}/issues/800/comments?per_page=100&page=1`]: comments,
            }),
          )
        ).ok;
      expect(await run([request, reply])).toBe(true);
      expect(await run([{ ...request, updated_at: '2026-12-15T21:00:00Z' }, reply])).toBe(false);
      expect(await run([request, reply], [])).toBe(false);
      expect(
        await run(
          [request, reply],
          [approval, { user: { id: 42 }, state: 'CHANGES_REQUESTED', commit_id: 'abc123' }],
        ),
      ).toBe(false);
      expect(await run([reply, request])).toBe(false);
      expect(await run([request, { ...reply, user: { id: 42 } }])).toBe(false);
      expect(
        await run([{ ...request, body: request.body.replace('abc123', 'other') }, reply]),
      ).toBe(false);
      expect(await run([request, { ...reply, body: 'Review skipped' }])).toBe(false);
    });

    it('ADR0095 an incomplete file list cannot hide a protected path behind a rename', async () => {
      const result = await check(
        routes({
          [`repos/${repository}/pulls/800/files?per_page=100&page=1`]: [
            { filename: 'new.md', previous_filename: 'old.md' },
          ],
          [`repos/${repository}/pulls/800/reviews?per_page=100&page=1`]: [
            { user: { id: rabbit }, state: 'APPROVED', commit_id: 'abc123' },
          ],
        }),
      );
      expect(result.tier).toBe('high');
      expect(result.ok).toBe(false);
    });

    // GitHub lists at most 3000 files of a pull request, so a larger one cannot be read whole.
    it('a pull request with more files than GitHub lists is high', async () => {
      const result = await check(
        routes({
          [`repos/${repository}/pulls/800`]: { ...pull, changed_files: 3001 },
          [`repos/${repository}/pulls/800/files?per_page=100&page=1`]: undefined,
        }),
      );

      expect(result.tier).toBe('high');
      expect(result.reasons).toEqual(['changes more files than GitHub lists']);
      expect(result.ok).toBe(false);
    });
  });

  // The gate guards itself: a pull request that edits the gate, its path list, the workflows, the
  // meta tests or the agents' settings and instructions is high, and the default branch's copy judges
  // it (ADR 0086 rule 1). test/meta/agent-sandbox.test.ts holds the list against CODEOWNERS; this
  // test holds that the gate reads the repository's own list the way it reads the fixture above.
  it('ADR0095 review machinery and primitives pending pilot IT confirmation need a person', () => {
    const repositoryRiskPaths = readFileSync(
      new URL('../../.github/risk-paths', import.meta.url),
      'utf8',
    );
    const tierOf = (file: string) =>
      assessRisk({ ...agentPull([file]), riskPaths: repositoryRiskPaths }).tier;

    for (const file of [
      'scripts/ci/risk-gate.mjs',
      '.github/risk-paths',
      '.github/workflows/ci.yml',
      'test/meta/workflows.test.ts',
      'test/meta/agent-sandbox.test.ts',
      'test/meta/security-docs.test.ts',
      'test/meta/collection.test.ts',
      'test/meta/docs.ts',
      'test/meta/workspace.test.ts',
      'test/meta/react-doctor.test.ts',
      'scripts/agents/auto-merge.mjs',
      '.claude/agents/blast-radius.md',
      '.claude/settings.json',
      '.claude/skills/web-module/SKILL.md',
      '.claude/launch.json',
      'CLAUDE.md',
      'AGENTS.md',
      'skills-lock.json',
      '.coderabbit.yaml',
      '.coderabbit.yml',
      'apps/web/src/ui/primitives/dialog.tsx',
    ]) {
      expect(tierOf(file), file).toBe('high');
    }
    for (const file of [
      'apps/backend/src/modules/core/permissions.ts',
      'modules/planning/domain/src/index.ts',
      'docs/adr/0086-risk-tiered-review-and-merge-of-agent-pull-requests.md',
      'test/meta/no-global-prefix.test.ts',
      'test/meta/spdx-headers.test.ts',
      'test/meta/doc-links.test.ts',
      'test/meta/docs.test.ts',
      'test/meta/docs-paths/x.ts',
      'apps/web/src/ui/components/data-table/data-table.tsx',
      'apps/web/test/ui/dialog.test.tsx',
    ]) {
      expect(tierOf(file), file).toBe('low');
    }
  });

  // The path list is a reviewed security boundary (ADR 0086 rule 1), so its whole content is pinned
  // on purpose: every edit to it is a two-place edit that a reviewer sees.
  it('ADR0095 pins the complete human review boundary', () => {
    const patterns = readFileSync(new URL('../../.github/risk-paths', import.meta.url), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));

    expect(patterns).toEqual([
      '/.github/',
      '/scripts/ci/',
      '/scripts/agents/',
      '/test/meta/agent-sandbox.test.ts',
      '/test/meta/agent-files.test.ts',
      '/test/meta/workflows.test.ts',
      '/test/meta/coderabbit.test.ts',
      '/test/meta/gates.test.ts',
      '/test/meta/collection.test.ts',
      '/test/meta/docs-paths.test.ts',
      '/test/meta/security-docs.test.ts',
      '/test/meta/security-policy.test.ts',
      '/test/meta/renovate.test.ts',
      '/test/meta/workspace.test.ts',
      '/test/meta/tooling.test.ts',
      '/test/meta/no-truncate.test.ts',
      '/test/meta/mit-imports.test.ts',
      '/test/meta/no-customer-data.test.ts',
      '/test/meta/compose.test.ts',
      '/test/meta/image.test.ts',
      '/test/meta/react-doctor.test.ts',
      '/test/meta/launch.test.ts',
      '/test/meta/integration-project.test.ts',
      '/test/meta/e2e.test.ts',
      '/test/meta/docs.ts',
      '/.claude/',
      '/CLAUDE.md',
      '/AGENTS.md',
      '/skills-lock.json',
      '/.coderabbit.*',
      '/apps/web/src/ui/primitives/',
    ]);
  });

  it('the job summary names the tier, each reason and what a high pull request waits for', () => {
    expect(summary({ tier: 'low', reasons: [], ok: false })).toContain('change requests');
    expect(summary({ tier: 'high', reasons: ['declares a high blast radius'], ok: false })).toBe(
      'Risk tier: **high**\n\n- The pull request declares a high blast radius.\n\nThe maintainer must approve this commit and outstanding change requests must be cleared (ADR 0095).\n',
    );
  });
});
