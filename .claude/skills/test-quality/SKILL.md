---
name: test-quality
description: Check whether NorthMES tests catch a specific regression. Use for test audits, weak assertions, manual mutation testing, or deciding whether to merge, replace or remove tests.
---

# Check a test against its requirement

Read `docs/agents/testing.md`. Pick one behaviour. Write down the input, expected result and forbidden side effects from the issue, plan, ADR or incident before reading how the implementation computes them. Flag any disputed assumption.

Find the tests at the interface that owns the behaviour. Compare their inputs, permissions, boundaries and observable outcomes. A hidden button, a refused command and an invisible row prove different things.

## Check the failure

Use the original failing run if it shows the regression. In a read-only review, inspect the evidence and report what remains unverified. Leave the checkout untouched.

For an editing task without that evidence:

1. Run the focused suite on the unchanged code. Resolve unrelated failures first.
2. In an isolated worktree with synthetic data, introduce one plausible mistake. For example, omit fixed setup from a duration. For a refused write, seed an unexpected row in the test fixture after the response. Leave authorization controls intact.
3. Rerun the same tests. Record which assertion failed and the expected and actual values. A timeout, compilation failure or broken fixture leaves the question open.
4. If the suite passes, check whether the mistake can change the required outcome. If it can, strengthen the nearest test or add the missing input. Run it against the mistake and confirm the intended failure.
5. Undo only the temporary change, even if a run fails. Inspect the diff and rerun the focused suite on correct code. Never commit the deliberate mistake.

## Decide what to keep

Apply the removal rules in `docs/agents/testing.md`. For a duplicate, repeat the same failure check on the surviving test after consolidation. Keep both if the evidence is inconclusive.

Give the reviewer the requirement, the surviving test, the observed failure and the result after restoration in the review prompt. Include the same evidence in the pull request. State which suites you ran and what remains uncertain.
