---
status: "proposed"
date: 2026-12-30
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: Krister Johansson
informed: contributors, coding agents and release maintainers
release: "later"
needs-confirmation: "maintainer (M-112: covered minor lines, fix classes by major, five-year LTS coverage and support end dates)"
---

# Backport fixes to supported release lines

## Context and problem statement

A plant may need a scheduling fix while it validates a major upgrade. If the same defect qualifies for a patch on supported lines `1.0`, `2.0` and `3.0`, each could ship its own next patch, for example `1.0.1`, `2.0.1` and `3.0.1`.

## Decision drivers

* Plants need to apply fixes without changing their database or breaking integrations.
* Maintainers need to know which releases still contain a defect after a fix merges to `main`.

## Considered options

* Support one minor per year for 12 months.
* Backport fixes to several supported major versions and selected long-term support (LTS) lines.

## Decision outcome

Propose the second option so plants can schedule major upgrades independently of patch installation. Start assessing fixes now. Defer maintenance branches and automation until after the first stable release.

### Changes to ADR 0038

This proposal would replace only the post-1.0 support window in [ADR 0038](0038-versions-and-releases-lockstep-0-x-release-please-api-reports.md#cadence-and-support). Until acceptance, ADR 0038 stands. Before 1.0 only the latest 0.x minor gets fixes.

The current major would get features and fixes, the previous major bug and security fixes, and the major before that critical bug fixes and security fixes. Selected LTS lines would get five years of fixes. Older lines outside those windows would need an extended support agreement.

Before promising support, the maintainer must answer [M-112](../plan/16-open-questions.md) and publish the covered minor lines, eligible fix classes and end date for each line. Use published commitments when assessing a fix.

### Assess backports

1. Check the published support policy, including [supported security versions](../../SECURITY.md#supported-versions), and applicable support agreements. Compare the affected code with the latest release tag on each covered line. Use a regression test or the change history to establish when the defect appeared.
2. Record the evidence and action for each line in the fix pull request, or in the private security report until disclosure. State whether a patch is needed and why. If the defect only exists on `main`, say so. If coverage is uncertain, record the next check and flag it for the maintainer.
3. Track each required patch through release. If a line has no maintenance process yet, flag it for the maintainer. A merge to `main` leaves released installations unchanged.
4. Once maintenance branches exist, adapt the smallest fix to each affected line. Preserve API, plugin and configuration compatibility. Escalate any required migration for a separate upgrade plan. Record each fixed version and link its release notes.

### Consequences

Each supported line needs its own review, regression evidence and release bundle.

### Confirmation

For each backport, reproduce the defect on the target line, run its regression test and CI checks with the fix, and verify that the patch leaves the migration list unchanged.

## Pros and cons of the options

One annual line limits maintenance work but can force an upgrade during a plant's validation cycle. Multiple lines let plants patch independently but require maintainers to adapt fixes when the code diverges.

## More information

Revisit [release delivery](../plan/13-delivery-and-github.md) and the pull request targeting rules before enabling maintenance branches.
