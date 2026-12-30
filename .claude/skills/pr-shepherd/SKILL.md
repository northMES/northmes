---
name: pr-shepherd
description: NorthMES recipe for tending the open pull requests northmes-agent opened after their sessions ended. Use when asked to shepherd, tend or sweep the open pull requests, in a scheduled headless session or by hand, so a rebase, a failed check, a CodeRabbit thread or a review request does not wait for the maintainer.
---

# Pull request shepherd

The shepherd reports GitHub's review decision and leaves reviewer selection to GitHub. Make one pass, report what still needs attention and end without waiting for checks or reviews.

The pass runs in the shepherd worktree, .claude/worktrees/shepherd, which the maintainer made once and which the scheduled command resets to `origin/main` before each pass (`docs/agents/shepherd.md`), so the session starts from reviewed instructions and code. A folder directly under .claude/worktrees is where the sandbox lets a session install and where the session start hook sets pnpm's store paths (CLAUDE.md, Sandbox); the main checkout is neither, and a session there must not install.

## The pass

1. Run `git fetch origin` and then `pnpm agent:shepherd`. It prints each open pull request northmes-agent opened with what it waits on, in the order to act, or `merging: nothing to do`.
2. For each pull request, act on its lines in the order printed, with the rules below. Skip a draft and a pull request whose only line is merging.
3. End with one line per pull request: its number, what you did, and what it still waits on. Write it to the standard output; a scheduled run keeps the output in its log. A line that needs the maintainer says so.

## The rules

- **A conflict with main.** A branch that is only behind main needs nothing: the merge queue builds it on main (ADR 0093). For a conflict, first `git diff --name-only origin/main...origin/<branch> -- .claude`: a branch that changes a file under `.claude/` cannot be checked out or rebased here, because the sandbox refuses writes to that folder inside the working directory; report it and go on. Otherwise, in the shepherd worktree, `git fetch origin <branch>` and `git checkout -B <branch> origin/<branch>`. When git refuses because the branch is checked out in another worktree, its session is still on it: report that and go on. Run `git rebase origin/main`. Resolve a conflict in a generated file (a schema snapshot, a `*.gen.*` file, the lockfile) by rebuilding it with the command that owns it (AGENTS.md); resolve a conflict in source by hand only when the intent is plain from both sides, and otherwise abort the rebase, report the pull request as needing a session on its branch, and go on. Run `pnpm install --frozen-lockfile` when the rebase changed the lockfile, and `pnpm check` after a source conflict; after a clean rebase, CI runs it. Push with `git push --force-with-lease`. The new head needs fresh approval. Re-read the report before acting on review requests for the old head. When done with the branch, `git checkout -q -B shepherd origin/main`, so the worktree holds reviewed code again.
- **A failed check.** Follow the rule in CLAUDE.md: read the log with `gh run view <run id> --log-failed` first. Re-run once with `gh run rerun <run id> --failed` only when the failure is outside the change, and write the run id and the reason on the pull request; a run id a comment on the pull request already names was re-run, and a second failure is real. A failure the change causes gets an issue that names the pull request and the failing test, linked from the pull request, unless one is linked already; a session on the branch picks it up.
- **CodeRabbit threads.** Follow the rule in CLAUDE.md: check each comment against the code, fix what holds in the shepherd worktree on that branch, test first when it changes behaviour, push, reply in the thread with the commit, and resolve the thread; reply with the reason to what does not hold, and resolve that thread too.
- **After every push**, check the new head's review status. Follow `docs/agents/coderabbit.md` if CodeRabbit requires a manual review trigger. Never ask the bot to approve.
- **A person's thread.** Leave it; only that person resolves it. A thread by a deleted account is the maintainer's: say so in the last lines.
- **Approval missing.** Report the GitHub review status and any outstanding objections to the maintainer. Never approve, dismiss a review or retry a review to get a lower score.
- **Argos.** Leave UI primitive swaps in draft until the branch session records the visual comparison for this head (ADR 0095). If the comparison is missing, report it to the branch session instead of enabling auto-merge. Report unexplained differences as regressions.
- **Auto-merge off.** Run `pnpm agent:auto-merge <number>` once (CLAUDE.md). On a pull request whose checks have all passed, the script puts it into the merge queue at once, which CLAUDE.md sanctions. A pull request that is in the queue is GitHub's: do nothing.
- **A pull request that left the queue.** GitHub takes a pull request out of the queue when a required check fails on the queue's commit, where the head's checks stay green. The report names the removal and, for a failed or timed-out check, the run to read: `gh run list --event merge_group --limit 100 --json headBranch,databaseId,conclusion`, the run whose branch is `gh-readonly-queue/main/pr-<number>-<sha>`. A removal for any other reason (a person took it out, a conflict, the queue cleared) is the maintainer's: report it and do not re-queue. Read its log by the rule above; a failure outside the change gets one re-run of that run and `pnpm agent:auto-merge <number>` once more, with the run id on the pull request, and a failure the change causes gets its issue. A removal a comment on the pull request already names was handled; the next one is real.
- **A blocked or not yet computed merge state.** Leave it for the next pass; a pull request blocked on two passes in a row goes to the maintainer in the last lines.

## Limits

The shepherd changes a branch only to resolve a conflict or to answer a CodeRabbit thread, and never changes the Validation impact or a workflow file. It merges nothing by hand: GitHub merges through auto-merge, which the pull request's own session or the shepherd turned on with the project script. It touches no pull request that northmes-agent did not open, the release pull request included. When a pass needs something only the maintainer can do, a workflow push, a disputed thread, an approval, it says so in its last lines and goes on with the next pull request.
