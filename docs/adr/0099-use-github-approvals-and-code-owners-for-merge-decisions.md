---
status: "proposed"
date: 2026-12-30
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: Krister Johansson
informed: contributors and coding agents
release: "1"
needs-confirmation: ""
---

# Use GitHub approvals and code owners for merge decisions

## Context and problem statement

The Risk workflow posts separate checks on pushes and reviews. An earlier failure can remain visible after approval. The repository also maintains two lists of protected files. On 2026-12-30 the maintainer chose native approval with mandatory code owner review for sensitive files.

## Decision drivers

* Keep the approval rule outside workflows that a pull request can edit.
* Keep one source for mandatory owner review and let CodeRabbit assess merge risk.

## Considered options

* Keep the custom reviewer and commit checks.
* Use GitHub's review decision and CodeRabbit's automatic approval policy.

## Decision outcome

Use the second option. Require one approval on `main`, review by the designated owner for files in `.github/CODEOWNERS`, dismissal of stale approvals on reviewable pushes and resolution of review conversations. Keep the required CI jobs and squash merge queue.

### Changes to ADR 0095

Replace the approval rules in [ADR 0095](0095-current-head-approval-for-every-agent-pull-request.md). CodeRabbit may approve at Minimal or Low risk. Disable approval on skipped reviews and author approval. If the bot cannot approve, report the missing review to the maintainer. A human can approve without a bot review. GitHub selects code owners. Agents neither select reviewers nor approve pull requests.

### Changes to ADR 0086

Retire [risk tiers](0086-risk-tiered-review-and-merge-of-agent-pull-requests.md), labels, the second path list and custom reviewer requests. Keep the fresh-context impact assessment as advice for reviewers.

### Changes to ADR 0093

Remove `risk gate` from the [queue's required checks](0093-merge-through-githubs-merge-queue-with-the-pull-request-checks-the-risk-gate-and-codeql-reporting-on-the-queues-commits.md). Retire the Risk and Risk refresh workflows. Leave the other checks and queue settings unchanged.

### Consequences

The maintainer reviews changes to the root `package.json` and `pnpm-workspace.yaml` because they define check commands and dependency audit policy. This includes routine pin updates in those files. Protect the license checker and its exception and clarification files, shared lint rules, generation command, ruleset diagnostic and root test and build configuration. Individual package scripts and application tests still need ordinary review.

GitHub counts eligible approvals outside protected files. It does not enforce the previous reviewer allowlist, require a CodeRabbit review on every agent pull request, or check the exact SHA of an approval after a push with no reviewable change. Review write access and app settings when either changes. An ordinary pull request without a bot approval can wait for human review without automatically notifying the maintainer.

### Confirmation

Run `pnpm repo:check-ruleset` on trusted `main`. The ruleset tests cover review settings and the workflow list. The agent sandbox tests check owner coverage. Check the [CodeRabbit settings](../agents/coderabbit.md#steps-for-krister) on ordinary and protected pull requests.

## Pros and cons of the options

The custom gate limits which identities can approve but duplicates GitHub review state and needs reruns. Native enforcement removes the workflow's label and rerun permissions but depends on repository access controls.

## More information

1. Verify native approval while the old check is still required. Pause the shepherd, record and disable existing auto-merge requests, and drain the queue.
2. After the maintainer reviews the workflow removal, remove only `risk gate` from the required checks immediately before queueing that change.
3. Verify the merged ruleset and queue. Once the old workflows have stopped, remove the obsolete `risk:high` and `risk:low` repository labels. Restore the recorded auto-merge requests for eligible pull requests and resume the shepherd.

If verification fails, keep merges paused and native protections active. To restore the workflows, revert through a protected pull request, verify the job reports on pull requests and queue commits, then require it again.
