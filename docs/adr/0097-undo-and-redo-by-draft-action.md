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

One drag can move several job orders. Discarding the draft to undo that drag also loses the planner's earlier work.

## Decision drivers

The planner must be able to reverse a whole cascade in one step, even after switching between the board and the order Gantt.

## Considered options

* Keep each draft action as one step.
* Keep each changed job order as one step.

## Decision outcome

This amends the release 1 cut in [ADR 0030](0030-a-planning-board-built-in-house.md). Keep one history per planner's draft at one plant. A completed drag or keyboard move includes its entire cascade. Cascade from here, Move back, Combine into a run, Split run and discarding one change each take one step. Previews and refusals take none.

Undo restores the previous draft, including runs. Redo restores the result. A new edit clears redo. Successful Save and Discard draft clear both stacks. An empty draft can still have history.

With focus in either grid, Ctrl+Z undoes and Ctrl+Shift+Z redoes. Use Cmd on macOS. My draft offers both buttons and stays available while either action is possible, an exception to [ADR 0090](0090-a-smooth-zoom-and-a-slim-bar-above-the-timeline-on-the-planning-board-and-the-order-gantt.md). Announce each action.

### Consequences

The browser retains earlier drafts in memory. Reloading loses history along with the in-memory draft.

### Confirmation

Draft store tests undo a two-row cascade. Screen tests exercise the keys and drawer on both timelines.

## Pros and cons of the options

### One step per action

Restoring the draft keeps the original placements even if the planner has since switched Cascade off. It costs memory for earlier versions of the changes list.

### One step per job order

A planner could undo just one row but could leave a cascade half undone.

## More information

Revisit history when the plan server takes over drafts under [ADR 0029](0029-per-planner-drafts-soft-locks-and-the-plan-revision.md). Save still commits the whole draft.
