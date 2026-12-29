// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The shepherd's view of the open pull requests (#978): `pnpm agent:shepherd` lists each open pull
// request that northmes-agent opened with what it waits on, so the pr-shepherd skill
// (.claude/skills/pr-shepherd/SKILL.md) can act on each one and the maintainer's step stays the
// approval. The script reads GitHub and prints; it changes nothing.

import {
  changeRequests,
  codeRabbit,
  codeRabbitApproved,
  codeRabbitReviewed,
  latestMaintainerReview,
  maintainer,
  maintainerApproved,
  quotaReached,
} from '../ci/risk-gate.mjs';

const repository = 'northMES/northmes';
const agentLogin = 'northmes-agent';
const coderabbit = 'coderabbitai';

// The conclusions and states of a check that block a merge: GitHub's CheckConclusionState and
// StatusState values other than success, neutral, skipped, pending and expected.
const failed = new Set([
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'STARTUP_FAILURE',
  'ACTION_REQUIRED',
  'ERROR',
]);

// The reasons the merge queue drops an entry for its checks: a failed check and a check that did
// not report in time. Every other reason (a person took it out, a conflict, the queue cleared) is
// not the shepherd's to undo.
const checkRemovals = new Set(['CI_FAILURE', 'CI_TIMEOUT']);

// Risk waits for a current approval (ADR 0095). Argos is advisory (ADR 0077).
const riskGate = 'risk gate';
const argos = 'argos';
const progress = 'CodeRabbit';
const reviewTimeout = 30 * 60 * 1000;

// A progress check can tell us to seek human review, never that the bot approved.
function reviewFinished(pull) {
  const checks = pull.checks.filter(({ name }) => name === progress);
  if (checks.length) {
    return checks.every(
      ({ conclusion }) =>
        failed.has(conclusion) || ['SUCCESS', 'SKIPPED', 'NEUTRAL'].includes(conclusion),
    );
  }
  return pull.reviews.some(
    ({ userId, state, commitId }) =>
      userId === codeRabbit && commitId === pull.headSha && state !== 'PENDING',
  );
}

/**
 * What one pull request waits on, in the order the shepherd acts: a draft is left alone; one in the
 * merge queue is GitHub's; a conflict needs a rebase, and a branch that is only behind main
 * nothing, since the queue builds it on main (ADR 0093); a failed check needs its log read, and so
 * does the queue run that dropped the pull request from the queue, whose failure shows on the
 * queue branch and not on the head; CodeRabbit's threads
 * need answers; a person's thread is theirs; a protected pull request or one CodeRabbit did not
 * approve waits for the maintainer, asked once per head (a request made since the head was
 * committed counts, also after a comment cleared it), or for its author once the maintainer asked
 * for changes; a pull request without auto-merge needs the one step of CLAUDE.md; a merge
 * state GitHub blocks for a reason the view does not show is named; and the rest is merging.
 * @param {{
 *   number: number,
 *   isDraft: boolean,
 *   mergeStateStatus: string,
 *   inMergeQueue: boolean,
 *   leftQueue: { reason: string } | undefined,
 *   autoMerge: boolean,
 *   tier: 'low' | 'high' | undefined,
 *   headSha: string,
 *   reviewStartedAt?: number,
 *   reviews: readonly { userId: number, state: string, commitId: string }[],
 *   reviewRequested: readonly number[],
 *   requestedSinceHead: readonly number[],
 *   checks: readonly { name: string, conclusion: string | undefined }[],
 *   threads: readonly { author: string | undefined, resolved: boolean }[],
 * }} pull
 * @param {number} now current time in milliseconds
 * @returns {string[]} one line per thing it waits on, or one line that says it is merging
 */
export function triage(pull, now = Date.now()) {
  if (pull.isDraft) return ['draft: leave it to its session'];
  if (pull.inMergeQueue) return ['in the merge queue: GitHub builds it on main and merges it'];
  const needs = [];
  const sha = pull.headSha.slice(0, 8);
  if (pull.mergeStateStatus === 'DIRTY') {
    needs.push(
      'conflict with main: rebase onto origin/main in the shepherd worktree, rebuild generated files with their command, and push',
    );
  }
  const pending = changeRequests(pull.reviews);
  const approved =
    pending.size === 0 &&
    (codeRabbitReviewed(pull.reviews, pull.headSha) || pull.quotaReached) &&
    (maintainerApproved(pull.reviews, pull.headSha) ||
      (pull.tier === 'low' && codeRabbitApproved(pull.reviews, pull.headSha)));
  const latest = latestMaintainerReview(pull.reviews);
  // A check name that passed at the head passed, also when an earlier run of it at the same head
  // failed or was cancelled, as a Risk run before an approval is.
  const passed = new Set(
    pull.checks.filter(({ conclusion }) => conclusion === 'SUCCESS').map(({ name }) => name),
  );
  for (const { name, conclusion } of pull.checks) {
    if (!failed.has(conclusion ?? '') || passed.has(name)) continue;
    if (name === progress || (name === riskGate && pull.tier && !approved)) continue;
    if (name === riskGate && approved) {
      needs.push(
        `risk gate red after the approval of ${sha}: wait a few minutes for Risk refresh, then re-run it by the rule of CLAUDE.md`,
      );
    } else if (name === argos) {
      needs.push(
        'Argos reports a visual difference: not a required check; the maintainer approves it in Argos',
      );
    } else {
      needs.push(
        `failed check ${name} (${conclusion}): read its log, then re-run it by the rule of CLAUDE.md or fix the change`,
      );
    }
  }
  const open = pull.threads.filter(({ resolved }) => !resolved);
  const bot = open.filter(({ author }) => author === coderabbit).length;
  if (bot > 0) {
    needs.push(
      `${bot} CodeRabbit ${bot === 1 ? 'thread' : 'threads'}: check each against the code, fix or reply with the reason, and resolve`,
    );
  }
  for (const author of new Set(
    open.filter((thread) => thread.author !== coderabbit).map(({ author }) => author),
  )) {
    needs.push(
      author === undefined
        ? 'thread by a deleted account: the maintainer resolves it'
        : `thread by ${author}: leave it for them to resolve`,
    );
  }
  if (pull.tier && !approved) {
    const timedOut =
      pull.reviewStartedAt !== undefined && now - pull.reviewStartedAt >= reviewTimeout;
    const asked =
      pull.reviewRequested.includes(maintainer) || pull.requestedSinceHead.includes(maintainer);
    const objection = pending.has(codeRabbit)
      ? pull.reviews.findLast(
          ({ userId, state }) => userId === codeRabbit && state === 'CHANGES_REQUESTED',
        )
      : undefined;
    if (objection && (!objection.commitId || objection.commitId === pull.headSha)) {
      needs.push('CodeRabbit requested changes: the branch needs a session, not a review request');
    } else if ([...pending].some((id) => id !== codeRabbit && id !== maintainer)) {
      needs.push('a reviewer requested changes: the branch needs a session, not a review request');
    } else if (latest?.commitId === pull.headSha && latest.state !== 'APPROVED') {
      needs.push(
        `the maintainer ${latest.state === 'DISMISSED' ? 'dismissed a review of' : 'requested changes on'} ${sha}: the branch needs a session, not a review request`,
      );
    } else if (objection) {
      const blocked = `CodeRabbit still blocks ${sha} with an earlier request for changes`;
      if (!timedOut && pull.tier === 'low') {
        needs.push(`${blocked}: wait for a new decision`);
      } else if (asked || latest?.commitId === pull.headSha) {
        needs.push(`${blocked}: the maintainer needs to investigate`);
      } else {
        needs.push(`${blocked}: request the maintainer's review`);
      }
    } else if (maintainerApproved(pull.reviews, pull.headSha)) {
      needs.push(
        timedOut || reviewFinished(pull)
          ? `missing CodeRabbit review of ${sha}: check for a review limit or skipped files, then follow docs/agents/coderabbit.md`
          : `waits for CodeRabbit to review ${sha}`,
      );
    } else if (asked) {
      needs.push(`waits for the maintainer's approval of ${sha}`);
    } else if (pull.tier === 'high') {
      needs.push(`new head ${sha} on a high pull request: re-request the maintainer's review`);
    } else if (reviewFinished(pull) || timedOut) {
      needs.push(`no CodeRabbit approval of ${sha}: request the maintainer's review`);
    } else {
      needs.push(`waits for CodeRabbit to review ${sha}`);
    }
  }
  if (pull.tier === undefined) {
    needs.push('no risk label yet: the Risk run has not reported; look again later');
  }
  if (pull.leftQueue !== undefined) {
    needs.push(
      checkRemovals.has(pull.leftQueue.reason)
        ? `left the merge queue (${pull.leftQueue.reason}): its checks failed on the queue commit, not on the head; find the run with gh run list --event merge_group --limit 100 --json headBranch,databaseId,conclusion and its branch gh-readonly-queue/main/pr-${pull.number}-<sha>, read its log by the rule of CLAUDE.md, then run pnpm agent:auto-merge ${pull.number} once more`
        : `left the merge queue (${pull.leftQueue.reason}): not for a failed check, so a person or the queue took it out; the maintainer decides whether it goes back`,
    );
  } else if (!pull.autoMerge) {
    needs.push(`auto-merge is off: run pnpm agent:auto-merge ${pull.number}`);
  }
  if (needs.length === 0 && pull.mergeStateStatus === 'BLOCKED') {
    needs.push(
      'blocked by GitHub for a reason this view does not show (a required check not reported yet, a ruleset rule): look again later, then ask the maintainer',
    );
  }
  if (needs.length === 0 && pull.mergeStateStatus === 'UNKNOWN') {
    needs.push('merge state not computed yet, as right after a push: look again later');
  }
  return needs.length > 0 ? needs : ['merging: nothing to do'];
}

/** The lines of the report: the pull request, then one indented line per need. */
export function report(pulls) {
  if (pulls.length === 0) return `${agentLogin} has no open pull request.`;
  return pulls
    .map(({ number, title, needs }) =>
      [`#${number} ${title}`, ...needs.map((need) => `  - ${need}`)].join('\n'),
    )
    .join('\n');
}

const reviewFields = `{
  pageInfo { hasPreviousPage startCursor }
  nodes { author { ... on User { databaseId } ... on Bot { databaseId } } state commit { oid } }
}`;
const earlierReviews = `query($id: ID!, $before: String!) {
  node(id: $id) {
    ... on PullRequest { reviews(last: 100, before: $before) ${reviewFields} }
  }
}`;

// GitHub's view of the open pull requests northmes-agent opened, through the search so the author
// filter is GitHub's and the page is not shared with Renovate's and the release pull requests.
const commentFields = `{
  pageInfo { hasPreviousPage startCursor }
  nodes { author { ... on Bot { databaseId } ... on User { databaseId } } body createdAt updatedAt }
}`;
const earlierComments = `query($id: ID!, $before: String!) {
  node(id: $id) { ... on PullRequest { comments(last: 100, before: $before) ${commentFields} } }
}`;
const query = `query($search: String!) {
  search(query: $search, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        id number title createdAt isDraft mergeStateStatus isInMergeQueue headRefOid
        autoMergeRequest { enabledAt }
        labels(first: 20) { nodes { name } }
        reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { databaseId } } } }
        timelineItems(itemTypes: [REVIEW_REQUESTED_EVENT, PULL_REQUEST_COMMIT, HEAD_REF_FORCE_PUSHED_EVENT], last: 100) { nodes {
          ... on PullRequestCommit { commit { oid } }
          ... on HeadRefForcePushedEvent { createdAt afterCommit { oid } }
          ... on ReviewRequestedEvent { createdAt requestedReviewer { ... on User { databaseId } } }
        } }
        dequeued: timelineItems(itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT], last: 1) { nodes {
          ... on RemovedFromMergeQueueEvent { createdAt reason }
        } }
        reviews(last: 100) ${reviewFields}
        comments(last: 100) ${commentFields}
        reviewThreads(first: 100) { nodes { isResolved comments(first: 1) { nodes { author { login } } } } }
        commits(last: 1) { nodes { commit { committedDate checkSuites(first: 1) { nodes { createdAt } } statusCheckRollup { contexts(first: 100) { nodes {
          ... on CheckRun { name conclusion startedAt }
          ... on StatusContext { context state }
        } } } } } }
      }
    }
  }
}`;

/**
 * The queue's latest removal of the pull request, when it was for this head and the pull request
 * is not back in the queue; a removal before the head was committed belongs to an older head.
 */
function leftQueueOf(node, committed) {
  const removal = node.dequeued?.nodes?.at(-1);
  if (node.isInMergeQueue === true || removal?.createdAt === undefined) return undefined;
  if (removal.createdAt < committed) return undefined;
  return { reason: removal.reason ?? 'no reason given' };
}

/** One pull request of the query's answer as triage reads it. */
export function fromGraph(node) {
  const labels = node.labels.nodes.map(({ name }) => name);
  const headCommit = node.commits.nodes[0]?.commit;
  const contexts = headCommit?.statusCheckRollup?.contexts.nodes ?? [];
  const committed = headCommit?.committedDate ?? '';
  // An old commit can be pushed today. Use the timeline order, not its author date.
  const events = node.timelineItems?.nodes ?? [];
  const head = events.findLastIndex(
    (event) => event.commit?.oid === node.headRefOid || event.afterCommit?.oid === node.headRefOid,
  );
  // A new head or bot review gets a window. An edit that reruns Risk does not.
  const start = [
    headCommit?.checkSuites?.nodes[0]?.createdAt ?? committed,
    events[head]?.createdAt,
    node.createdAt,
    node.autoMergeRequest?.enabledAt,
    ...contexts.filter(({ name }) => name === progress).map(({ startedAt }) => startedAt),
  ]
    .filter(Boolean)
    .sort()
    .at(-1);
  return {
    number: node.number,
    quotaReached: quotaReached(
      (node.comments?.nodes ?? []).map(({ author, body, createdAt, updatedAt }) => ({
        user: { id: author?.databaseId },
        body,
        created_at: createdAt,
        updated_at: updatedAt,
      })),
      node.headRefOid,
    ),
    title: node.title,
    isDraft: node.isDraft,
    mergeStateStatus: node.mergeStateStatus,
    inMergeQueue: node.isInMergeQueue === true,
    leftQueue: leftQueueOf(node, committed),
    autoMerge: node.autoMergeRequest !== null,
    tier: labels.includes('risk:high') ? 'high' : labels.includes('risk:low') ? 'low' : undefined,
    headSha: node.headRefOid,
    reviewStartedAt: Date.parse(start),
    reviews: node.reviews.nodes.map((review) => ({
      userId: review.author?.databaseId ?? 0,
      state: review.state,
      commitId: review.commit?.oid ?? '',
    })),
    reviewRequested: node.reviewRequests.nodes.map(
      ({ requestedReviewer }) => requestedReviewer?.databaseId ?? 0,
    ),
    requestedSinceHead: events
      .slice(head + 1)
      .filter(
        (event) =>
          event.requestedReviewer !== undefined && (head !== -1 || event.createdAt >= committed),
      )
      .map(({ requestedReviewer }) => requestedReviewer?.databaseId ?? 0),
    checks: contexts.map((context) =>
      'context' in context
        ? { name: context.context, conclusion: context.state }
        : { name: context.name, conclusion: context.conclusion ?? undefined },
    ),
    threads: node.reviewThreads.nodes.map((thread) => ({
      author: thread.comments.nodes[0]?.author?.login ?? undefined,
      resolved: thread.isResolved,
    })),
  };
}

// An objection stands until the same reviewer changes their decision, even pages later.
export async function loadPulls(request) {
  const { search } = await request(query, {
    search: `repo:${repository} is:pr is:open author:${agentLogin}`,
  });
  const pulls = [];
  for (const node of search.nodes) {
    if (node.number === undefined) continue;
    let page = node.reviews;
    const reviews = [...page.nodes];
    while (page.pageInfo.hasPreviousPage) {
      const before = page.pageInfo.startCursor;
      if (!before) throw new Error(`Missing review cursor for #${node.number}`);
      const data = await request(earlierReviews, { id: node.id, before });
      page = data.node.reviews;
      reviews.unshift(...page.nodes);
    }
    let commentPage = node.comments;
    const comments = [...(commentPage?.nodes ?? [])];
    while (commentPage?.pageInfo?.hasPreviousPage) {
      const before = commentPage.pageInfo.startCursor;
      if (!before) throw new Error(`Missing comment cursor for #${node.number}`);
      const data = await request(earlierComments, { id: node.id, before });
      commentPage = data.node.comments;
      comments.unshift(...commentPage.nodes);
    }
    pulls.push(fromGraph({ ...node, reviews: { nodes: reviews }, comments: { nodes: comments } }));
  }
  return pulls;
}

async function github(query, variables) {
  const token = process.env.GH_TOKEN ?? '';
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify({ query, variables }),
  });
  if (!response.ok) {
    console.error(`GitHub answered ${response.status} to the pull request query.`);
    process.exit(1);
  }
  const { data, errors } = await response.json();
  if (errors || !data) {
    const reason = errors ? errors.map(({ message }) => message).join('; ') : 'no result';
    console.error(`GitHub refused the query: ${reason}`);
    process.exit(1);
  }
  return data;
}

if (import.meta.main) {
  const pulls = await loadPulls(github);
  console.log(report(pulls.map((pull) => ({ ...pull, needs: triage(pull) }))));
}
