---
status: "proposed"
date: 2026-12-15
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: ADR 0086, ADR 0093 and ADR 0094
informed: contributors and coding agents
release: "1"
needs-confirmation: ""
---

# Current head approval for every agent pull request

## Context and problem statement

[ADR 0086](0086-risk-tiered-review-and-merge-of-agent-pull-requests.md) lets a low pull request merge without an approving review. A high one always needs the maintainer, even when only the title or the author's assessment made it high. Neither tells us whether an independent reviewer examined the commit that will merge.

## Decision drivers

* Require evidence of review outside the authoring session on every head.
* Keep changes to the review rules under the maintainer's control.
* Let work continue with maintainer approval when CodeRabbit reaches its review limit.

## Considered options

* Keep the author-reported risk floor.
* Allow a low-risk CodeRabbit approval outside protected paths, with the maintainer as fallback.
* Require the maintainer on every pull request.

## Decision outcome

Chosen option: "Allow a low-risk CodeRabbit approval outside protected paths, with the maintainer as fallback", because it gives every change a review without letting the author choose who can approve it.

### Changes to ADR 0086

Replace the tier and approval rules in rules 1 to 3, the review requests in rule 5 and the CodeRabbit trigger in rule 6:

1. `risk:high` means only the maintainer can approve. This covers any author other than `northmes-agent`, an incomplete file list, or a match against `.github/risk-paths` on the default branch, including either name of a rename. Keep the existing protected paths, add `.coderabbit.*` and mirror the list in CODEOWNERS.
2. `risk:low` means eligible for CodeRabbit approval. It covers every other agent pull request. Keep the fresh-context Blast radius review and report its Tier and the Validation impact. Neither report, a breaking title nor an editable label determines eligibility.
3. On the pull request and in the queue, `Risk / risk gate` requires an effective `APPROVED` review on the pull request's current head by the maintainer or, for eligible changes only, `coderabbitai[bot]`. A push invalidates earlier approvals. An outstanding request for changes blocks either route. Resolving a thread does not withdraw a review.
4. Request CodeRabbit review before queueing every `northmes-agent` head on both tiers. A submitted review comment counts as review, not approval. Dismissal removes a decision but does not erase the review. Pending drafts, progress checks and previous heads do not count. The only exception is a review limit: require a new quota reply from CodeRabbit after the agent's request for that head, maintainer approval on that commit and no outstanding objections.
5. Enable automatic review across both tiers. Set `auto_approvals.max_merge_risk` to `low` (Minimal or Low) and disable author approval. For higher or missing risk scores the shepherd requests the maintainer on that head. Protected changes go straight to the maintainer.

Keep GitHub auto-merge, the required checks, resolved conversations and [ADR 0093's merge queue](0093-merge-through-githubs-merge-queue-with-the-pull-request-checks-the-risk-gate-and-codeql-reporting-on-the-queues-commits.md). The queue checks the original pull request head for approval, not the synthetic queue commit.

### Changes to ADR 0094

Keep `apps/web/src/ui/primitives/` protected until pilot IT confirms the [ADR 0094](0094-ui-sdk-as-the-component-base-of-the-web-app-in-place-of-shadcn-on-base-ui.md) browser floor on station and planner PCs (IT-21). Before the first swap, record confirmation and remove that path from the risk list, CODEOWNERS and the boundary test in a maintainer-reviewed pull request. Subsequent swaps use the ordinary approval policy. Run the affected end-to-end specs, review Argos differences, justify intended changes and fix regressions. Argos remains advisory.

### Consequences

* Every new head needs approval, even after a rebase. Review limits can increase the maintainer's workload.
* CodeRabbit can miss a harmful migration or access change even when the Blast radius report warns about it. A revert cannot recover lost data ([risk A-08](../security/risks.md)).

### Confirmation

* `scripts/ci/risk-gate.test.ts` checks eligibility, reviewer identity, stale approvals and requests for changes. `test/meta/workflows.test.ts` checks the default-branch gate and merge groups.
* `test/meta/coderabbit.test.ts` checks review and approval settings. `scripts/agents/shepherd.test.ts` checks escalation when approval is missing.

## Pros and cons of the options

### Keep the author-reported risk floor

It routes obvious hazards to a person but lets the author's own assessment remove independent review.

### Allow a low-risk CodeRabbit approval

GitHub records the approving identity and commit. The gate cannot establish which settings produced a bot approval, so the maintainer must verify the effective configuration.

### Require the maintainer on every pull request

This removes reliance on bot judgment but makes every update wait for one person.

## More information

Follow [CodeRabbit setup and rollback](../agents/coderabbit.md#steps-for-krister) before trusting bot approvals. Revisit after a missed high-impact change or a change to the plan or approval policy.
