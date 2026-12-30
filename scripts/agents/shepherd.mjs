// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// Read-only triage for open pull requests by northmes-agent (ADR 0099).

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

const argos = 'argos';
const progress = 'CodeRabbit';
// Existing heads can retain these results after the workflows are removed.
const retired = new Set(['risk gate', 'risk label', 'risk refresh']);

/**
 * GitHub evaluates approvals, including code owners and stale reviews. Review threads
 * and failed checks can still require action after approval.
 * @param {{
 *   number: number,
 *   isDraft: boolean,
 *   mergeStateStatus: string,
 *   inMergeQueue: boolean,
 *   leftQueue: { reason: string } | undefined,
 *   autoMerge: boolean,
 *   reviewDecision: string | null,
 *   headSha: string,
 *   checks: readonly { name: string, conclusion: string | undefined }[],
 *   threads: readonly { author: string | undefined, resolved: boolean }[],
 * }} pull
 * @returns {string[]} one line per thing it waits on, or one line that says it is merging
 */
export function triage(pull) {
  if (pull.isDraft) return ['draft: leave it to its session'];
  if (pull.inMergeQueue) return ['in the merge queue: GitHub builds it on main and merges it'];
  const needs = [];
  const sha = pull.headSha.slice(0, 8);
  if (pull.mergeStateStatus === 'DIRTY') {
    needs.push(
      'conflict with main: rebase onto origin/main in the shepherd worktree, rebuild generated files with their command, and push',
    );
  }
  const passed = new Set(
    pull.checks.filter(({ conclusion }) => conclusion === 'SUCCESS').map(({ name }) => name),
  );
  for (const { name, conclusion } of pull.checks) {
    if (!failed.has(conclusion ?? '') || passed.has(name)) continue;
    if (name === progress || retired.has(name)) continue;
    if (name === argos) {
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
  if (pull.reviewDecision === 'CHANGES_REQUESTED') {
    needs.push(`changes requested on ${sha}: the branch needs a session`);
  } else if (pull.reviewDecision === 'REVIEW_REQUIRED') {
    needs.push(`waits for approval of ${sha}`);
  } else if (pull.reviewDecision !== 'APPROVED') {
    needs.push('GitHub has not reported a review decision: look again later');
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

// GitHub's view of the open pull requests northmes-agent opened, through the search so the author
// filter is GitHub's and the page is not shared with Renovate's and the release pull requests.
const query = `query($search: String!) {
  search(query: $search, type: ISSUE, first: 100) {
    nodes {
      ... on PullRequest {
        number title isDraft mergeStateStatus isInMergeQueue headRefOid reviewDecision
        autoMergeRequest { enabledAt }
        dequeued: timelineItems(itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT], last: 1) { nodes {
          ... on RemovedFromMergeQueueEvent { createdAt reason }
        } }
        reviewThreads(first: 100) { nodes { isResolved comments(first: 1) { nodes { author { login } } } } }
        commits(last: 1) { nodes { commit { committedDate statusCheckRollup { contexts(first: 100) { nodes {
          ... on CheckRun { name conclusion }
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
  const headCommit = node.commits.nodes[0]?.commit;
  const contexts = headCommit?.statusCheckRollup?.contexts.nodes ?? [];
  const committed = headCommit?.committedDate ?? '';
  return {
    number: node.number,
    title: node.title,
    isDraft: node.isDraft,
    mergeStateStatus: node.mergeStateStatus,
    inMergeQueue: node.isInMergeQueue === true,
    leftQueue: leftQueueOf(node, committed),
    autoMerge: node.autoMergeRequest !== null,
    reviewDecision: node.reviewDecision,
    headSha: node.headRefOid,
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

export async function loadPulls(request) {
  const { search } = await request(query, {
    search: `repo:${repository} is:pr is:open author:${agentLogin}`,
  });
  return search.nodes.filter((node) => node.number !== undefined).map(fromGraph);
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
