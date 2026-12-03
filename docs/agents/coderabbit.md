# CodeRabbit

CodeRabbit (`coderabbitai[bot]`) reviews pull requests to `main`. Its approval can satisfy the required risk gate, so the maintainer must verify the [effective configuration](#steps-for-krister) before enabling it.

## What it checks

Automatic review covers both tiers and incremental pushes. The session's `pnpm agent:auto-merge` also requests a review on either tier so a repository that needs a manual trigger gets one. After each push to an open pull request run `pnpm agent:auto-merge <number> --review-only`. It requests a review once per head without changing auto-merge. A review is not an approval.

Under [ADR 0095](../adr/0095-current-head-approval-for-every-agent-pull-request.md), every agent head needs a submitted CodeRabbit review. `risk:low` accepts a current CodeRabbit approval at Minimal or Low merge risk or the maintainer's approval. On `risk:high` only the maintainer can approve. Clear all requests for changes and resolve every thread.

If CodeRabbit skips a head, check the reason, correct the trigger and request a full review. For a fully filtered diff, identify the excluded files and ask the maintainer to review the filter before proceeding. A walkthrough or progress check alone does not count.

Only a confirmed review limit permits maintainer approval without a CodeRabbit review. The gate checks for a new quota reply from the bot after the agent's SHA-marked request. If the reply comes after approval, rerun Risk once on that head after the active runs finish. A timeout alone does not qualify.

It does not review the lockfiles (`pnpm-lock.yaml`, `skills-lock.json`), the committed GraphQL snapshot (`schema/*.graphql`), `pnpm gen` output (`*.gen.ts`), Vitest snapshots, generated reference docs under `apps/docs/reference`, `CHANGELOG.md`, the vendored skills in `.claude/skills` (except the security-audit validators and their tests, which run on the maintainer's machine), or the internal research material, which is gitignored and filtered only in case a file is committed. CodeRabbit's own defaults also skip images (including `*.svg`), `*.csv`, `*.map` and directories named `generated`, `__generated__` or `gen`.

Path instructions tell CodeRabbit what to flag per area. When a branch changes `.coderabbit.yaml`, the `code-reviewer` agent (`.claude/agents/code-reviewer.md`) uses the path instructions and filters on `main`. Only the maintainer can approve that change.

| Path | What CodeRabbit flags |
|---|---|
| `apps/backend/src/modules/**` | Writes outside a registered command handler, a write path without `can()` at the target's scope, writes outside the command's audit context, queries outside the scoped transaction helper, SQL on another module's schema, `sql.raw` and friends, `Date` query parameters, AI SDK calls outside `apps/backend/src/modules/ai/model-call.ts` |
| `modules/*/domain/**`, `apps/backend/src/modules/*/domain/**` | Imports of Nest, Kysely or `pg`, and use of `process.env` |
| `**/migrations/**/*.sql` outside `docs/sources` | Missing expand or contract marker, a new table without row-level security and split policies, `FOR ALL` policies, write policies wider than the read policy, `TRUNCATE` grants, missing audit trigger or uuid `id`, secret-like columns, `CREATE INDEX CONCURRENTLY` advice |
| `apps/web/src/**`, `packages/ui/**` | WCAG 2.2 AA gaps (keyboard, single-pointer alternative to drag, 24 px targets, state by color alone, missing names and labels, focus hidden), live regions outside `announce()`, direct `@ui-sdk/*` imports outside the primitives, any `@base-ui/*` or Radix import, values that are not tokens |
| MIT packages (`packages/contracts`, `sdk`, `web-sdk`, `ui`, `testing`, `modules/*/contracts`) | Imports of AGPL code, a license field that is not MIT, breaking changes without `!` in the PR title |
| `**/*.test.{ts,tsx}`, `**/e2e/**` | A behaviour change without a test, a shared database instead of `@testcontainers/postgresql`, real AI calls outside `*.ai.test.ts` files and `pnpm test:e2e:ai` runs |
| `docs/adr/**` | Missing MADR front matter, a new ADR with a status other than `proposed`, Confirmation items that name no test, lint rule or CI check |
| `docs/**`, `**/*.md`, `.github/**/*.md`, `apps/docs/**/*.mdx` | Em and en dashes, Title Case headings, curly quotes, emojis, MDX components outside the portable subset |
| `.github/workflows/**` | Actions not pinned by SHA, broad permissions, `pull_request_target`, checkout without `persist-credentials: false`, event values interpolated into scripts |
| `.coderabbit.yaml` | Changes that weaken review coverage, raise the automatic approval threshold or enable author approval |

Pre-merge checks only warn; they never block a merge. The title check asks for a Conventional Commit written for users, because the PR title becomes the changelog line. The linked issue check looks for out-of-scope changes. Three custom checks look for AGPL imports in MIT packages, new tables without row-level security outside `docs/sources`, and source changes without a test change.

Tools that stay on include Biome, Squawk (Postgres migrations), actionlint, zizmor and the secret scanners. ESLint and Oxlint are off because the repository lints with Biome. SQLFluff and LanguageTool are off because the repository has no SQL layout rules and uses its own prose rules.

These features are off: poems, fortunes, label and reviewer suggestions, the finishing touches that commit code (docstrings, unit tests, simplify, autofix, CI fix, merge conflict resolution), issue enrichment and issue plans, automatic chat replies, and the legacy commit status. The CodeRabbit check run is on ([ADR 0065](../adr/0065-coderabbit-check-run-and-a-required-approval-on-main.md)): it shows the review's progress on the head commit, and a review error does not fail it.

## Handoff

[Handoff](handoff/README.md) is paused. Its historical review loop does not determine merge eligibility.

## Commands

Post these as top-level comments on the pull request.

| Command | Effect |
|---|---|
| `@coderabbitai review` | Reviews the commits since the last review. Uses one review. |
| `@coderabbitai full review` | Reviews the whole pull request again. Uses one review. |
| `@coderabbitai resolve` | Resolves all CodeRabbit threads without approving. |
| `@coderabbitai rate limit` | Shows the remaining review allowance without using a review. |
| `@coderabbitai configuration` | Shows the settings in effect and where each one came from. |

## Steps for Krister

1. Check that the organization installation covers this repository, can submit GitHub reviews and has automatic approvals with a merge risk threshold on the active plan, beyond any trial. Do not buy a plan. Without support, keep automatic approval off and use maintainer review.
2. Enforce the approval policy from a trusted source outside the pull request. Check organization overrides and the effective settings with `@coderabbitai configuration`. Require automatic reviews on both tiers, `auto_approvals` with `max_merge_risk: low`, and `allow_author_approval: false`. Verify a branch cannot relax these settings, including through an alternate configuration file or an author command. Protect `.coderabbit.yaml` itself. If a branch can override the policy, keep bot approvals disabled. The gate sees the approving identity and commit, not the policy behind the review.
3. Pause the shepherd and auto-merge on other pull requests and drain the queue. Merge the protected change with maintainer approval. Keep the ruleset and required checks. Re-run Risk on open heads. With auto-merge off on a test pull request, verify a real bot approval satisfies the gate only on an eligible head. Push again and check that the old approval no longer counts. Confirm a protected change still waits for you and a missing approval appears in the shepherd report. Then verify the queue run checks the same head and resume the schedule and auto-merge.
4. To roll back, pause auto-merge and remove affected entries from the queue. Disable automatic approvals at the trusted source, dismiss outstanding bot approvals and re-run Risk. Require maintainer approval on every head while reverting the policy through a protected pull request. Check the gate on open heads before resuming the queue. Keep required checks in place throughout.
