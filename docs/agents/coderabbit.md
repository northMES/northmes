# CodeRabbit

CodeRabbit (`coderabbitai[bot]`) reviews pull requests to `main`. GitHub counts its approval toward the required review. Only the designated owner can satisfy code owner review. Verify the [effective configuration](#steps-for-krister) before relying on automatic approvals.

## What it checks

Check the GitHub review decision after each push. If CodeRabbit says the repository needs a manual trigger, post `@coderabbitai review` once for that head. Check for an existing request first.

CodeRabbit can approve at Minimal or Low merge risk. If it does not approve, report that human review is needed. GitHub counts eligible approvals independently of CodeRabbit's score. It does not restrict approvals outside protected files to a named account. A maintainer can approve without waiting for a bot review.

If CodeRabbit skips a head, check the reason, correct the trigger and request a full review. For a fully filtered diff, identify the excluded files and ask the maintainer to review the filter before proceeding. A walkthrough or progress check alone does not count.

Address requests for changes and resolve conversations before merging. Leave a person's thread for that person to resolve. A resolved thread and an approving review are separate decisions.

It does not review the lockfiles (`pnpm-lock.yaml`, `skills-lock.json`), the committed GraphQL snapshot (`schema/*.graphql`), `pnpm gen` output (`*.gen.ts`), Vitest snapshots, generated reference docs under `apps/docs/reference`, `CHANGELOG.md`, the vendored skills in `.claude/skills` (except the security-audit validators and their tests, which run on the maintainer's machine), or the internal research material, which is gitignored and filtered only in case a file is committed. CodeRabbit's own defaults also skip images (including `*.svg`), `*.csv`, `*.map` and directories named `generated`, `__generated__` or `gen`.

Path instructions tell CodeRabbit what to flag per area. The caller supplies the `code-reviewer` agent with the path instructions and filters from `origin/main` even when the branch changes `.coderabbit.yaml`. Only the maintainer can approve that change.

For both local reviews, [prepare the review inputs](../../CLAUDE.md#review-before-the-pull-request) in a trusted checkout. Never start the review in an untrusted submission or load its branch-local configuration. A submitted agent definition, setting, skill or hook could run before a reviewer sees the diff. Use trusted configuration and pass the diff as inert text. Stop if the caller cannot verify the branch or supply the complete change.

Start with a clean base and isolate only the intended changes. Check scope and confidentiality locally before sharing any paths or content. If scope is unclear or a required input cannot be shared safely, stop. Resolve the problem before review. Never leave out a required change to obtain a verdict.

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
2. Verify organization overrides and the effective settings with `@coderabbitai configuration`. Require automatic review, `max_merge_risk: low`, `approve_on_skipped_review: false` and `allow_author_approval: false`. Protect `.coderabbit.*` through `CODEOWNERS`. Disable automatic approvals if a branch or author command can relax these settings.
3. Check GitHub's [native rules](agent-isolation.md#1-code-owner-review-on-main). With auto-merge off, verify a CodeRabbit approval alone satisfies an ordinary change, a new reviewable push dismisses it, and a protected file still requires you. Check who has write access because an eligible human reviewer can also satisfy the rule.
4. If approvals behave unexpectedly, pause auto-merge, remove affected queue entries, disable automatic approvals and dismiss suspect approvals. Keep the one-approval rule, owner review, conversation resolution and CI in place. Review open requests before resuming.
