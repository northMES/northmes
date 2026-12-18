---
status: proposed
date: 2026-12-18
decision-makers: proposed by the planning session, to be confirmed by Krister Johansson
consulted: Krister Johansson (undo, 2026-10-29, issue 900)
informed: planning contributors
release: "1"
needs-confirmation: ""
---

# Undo and redo by draft action

## Context and problem statement

One drag on the planning board or order Gantt can move several job orders. Discarding the draft to undo that drag also loses the planner's earlier work.

## Decision drivers

The planner must be able to reverse a whole cascade in one step, even after switching between the board and the order Gantt.

## Considered options

* One step per action
* One step per job order

## Decision outcome

Chosen option: "One step per action", because the planner moves a single job order and the cascade moves the others.

This amends the release 1 cut in [ADR 0030](0030-a-planning-board-built-in-house.md). Keep one history per planner's draft at one plant. A completed drag or keyboard move includes its entire cascade. Cascade from here, Move back, Combine into a run, Split run and discarding one change each take one step. Previews and refusals take none.

Undo restores the previous draft, including runs. Redo restores the result. A new edit clears redo. Successful Save and Discard draft clear both stacks. An empty draft can still have history.

With focus in either grid, Ctrl+Z undoes and Ctrl+Shift+Z redoes. Both shortcuts also accept Cmd in place of Ctrl. My draft offers both buttons and stays available while either action is possible, an exception to [ADR 0090](0090-a-smooth-zoom-and-a-slim-bar-above-the-timeline-on-the-planning-board-and-the-order-gantt.md). Announce each action.

### Changes to ADR 0055

Krister Johansson accepted undo on 2026-10-29 (#900). This adds one row to the release 1 ledger of [ADR 0055](0055-release-1-scope-under-option-b-and-the-scope-rule.md).

| Addition | Estimate (raw days) |
|---|---|
| ADR 0097: undo and redo of draft actions on both timelines | not estimated |

### Consequences

* Good, because switching views keeps the same history.
* Bad, because reloading loses history along with the in-memory draft.

### Confirmation

In `apps/web/test/modules/planning/`:

* `gantt-draft.test.ts` restores both rows of a cascade and checks plant isolation.
* `timeline-bar.test.tsx` checks the shortcuts, drawer actions and announcements on both timelines.
* `gantt-run.test.tsx` checks focus after undo removes a run and reverses a split from the drawer.

## Pros and cons of the options

### One step per action

* Good, because restoring the draft keeps the original placements even if the planner has since switched Cascade off.
* Bad, because the browser retains earlier versions of the changes list.

### One step per job order

* Good, because a planner could undo just one row.
* Bad, because this could leave a cascade half undone.

## More information

Revisit history when the plan server takes over drafts under [ADR 0029](0029-per-planner-drafts-soft-locks-and-the-plan-revision.md). Save still commits the whole draft.
