// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// GitHub handles reviewer selection and stale approvals (ADR 0099).
const agent = 345317483; // northmes-agent

/** @param {{ authorId: number, baseRef?: string, fromFork?: boolean }} pull */
export function assertEligible({ authorId, baseRef, fromFork }) {
  if (authorId !== agent) {
    throw new Error('Only a pull request that northmes-agent opened takes this step.');
  }
  if (baseRef !== 'main') {
    throw new Error(`The pull request targets ${baseRef}; open it against main (AGENTS.md).`);
  }
  if (fromFork !== false) {
    throw new Error('Cannot enable auto-merge for a fork or a missing head repository.');
  }
}

const mutations = {
  enqueuePullRequest:
    'mutation($id: ID!, $sha: GitObjectID!) { enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $sha }) { clientMutationId } }',
  mergePullRequest:
    'mutation($id: ID!, $sha: GitObjectID!) { mergePullRequest(input: { pullRequestId: $id, mergeMethod: SQUASH, expectedHeadOid: $sha }) { clientMutationId } }',
  enablePullRequestAutoMerge:
    'mutation($id: ID!, $sha: GitObjectID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH, expectedHeadOid: $sha }) { clientMutationId } }',
};

// An approved, clean pull request can enter the queue immediately (ADR 0093).
/**
 * @param {string} mergeableState GitHub's mergeable_state of the pull request
 * @param {boolean} queueEnabled whether the base branch merges through a merge queue
 * @param {string | null} reviewDecision GitHub's decision under the base branch rules
 * @returns {{ mutation: keyof typeof mutations, query: string, now: boolean }}
 */
export function mergeMutation(mergeableState, queueEnabled, reviewDecision) {
  const now = mergeableState === 'clean' && reviewDecision === 'APPROVED';
  const mutation = now
    ? queueEnabled
      ? 'enqueuePullRequest'
      : 'mergePullRequest'
    : 'enablePullRequestAutoMerge';
  return { mutation, query: mutations[mutation], now };
}

async function github(path, token, init = {}) {
  const response = await fetch(`https://api.github.com/${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} to ${init.method ?? 'GET'} /${path}`);
  }
  return response.json();
}

if (import.meta.main) {
  const repository = 'northMES/northmes';
  const token = process.env.GH_TOKEN ?? '';
  const pullNumber = Number(process.argv[2]);
  if (!Number.isInteger(pullNumber) || pullNumber <= 0 || process.argv.length !== 3) {
    console.error('Usage: pnpm agent:auto-merge <pull request number>');
    process.exit(2);
  }
  const pull = await github(`repos/${repository}/pulls/${pullNumber}`, token);
  try {
    assertEligible({
      authorId: pull.user.id,
      baseRef: pull.base.ref,
      fromFork: !pull.head.repo || pull.head.repo.id !== pull.base.repo.id,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  const { data } = await github('graphql', token, {
    method: 'POST',
    body: JSON.stringify({
      query:
        'query($id: ID!) { node(id: $id) { ... on PullRequest { isMergeQueueEnabled reviewDecision } } }',
      variables: { id: pull.node_id },
    }),
  });
  if (typeof data?.node?.isMergeQueueEnabled !== 'boolean') {
    throw new Error('Could not read the merge queue status from GitHub.');
  }
  const { isMergeQueueEnabled: queueEnabled, reviewDecision } = data.node;
  const mutate = (name) =>
    github('graphql', token, {
      method: 'POST',
      body: JSON.stringify({
        query: mutations[name],
        variables: { id: pull.node_id, sha: pull.head.sha },
      }),
    });
  let { mutation, now } = mergeMutation(pull.mergeable_state, queueEnabled, reviewDecision);
  let { errors } = await mutate(mutation);
  // A pull request GitHub reports as blocked while it can enter the queue is refused auto-merge
  // with "clean status"; the queue takes it.
  if (
    errors &&
    queueEnabled &&
    reviewDecision === 'APPROVED' &&
    !now &&
    errors.some(({ message }) => /clean status/i.test(message))
  ) {
    mutation = 'enqueuePullRequest';
    now = true;
    ({ errors } = await mutate(mutation));
  }
  if (errors) {
    console.error(`GitHub refused ${mutation}: ${errors.map(({ message }) => message).join('; ')}`);
    process.exit(1);
  }
  console.log(
    now
      ? queueEnabled
        ? `#${pullNumber} is in the merge queue. GitHub builds it on the latest main, checks it and squash-merges it. You are done.`
        : `#${pullNumber} is squash-merged.`
      : `Auto-merge is on for #${pullNumber}. It ${queueEnabled ? 'joins the merge queue' : 'squash-merges'} after GitHub confirms approval and all required checks pass.`,
  );
}
