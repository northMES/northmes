// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// Risk / risk gate (ADR 0095). The tier says who can approve, not whether approval has arrived.

import { appendFileSync } from 'node:fs';
import { errorAnnotation } from './annotation.mjs';
import { entryLines, pathMatcher } from './path-patterns.mjs';
import { eventPullNumber } from './pull-request.mjs';

// The app's GitHub account, not its display name, summary, labels or check status.
export const codeRabbit = 136622811; // coderabbitai[bot]

// The machine user that agent sessions open pull requests as (ADR 0084), by GitHub user id, which a
// rename does not change.
export const agent = 345317483; // northmes-agent

// The maintainer, whose approval of the head commit lets a high pull request pass. A second
// maintainer needs a change here (ADR 0086).
export const maintainer = 24939000; // Krister-Johansson

// The review states that replace an earlier one; a comment leaves an approval standing. GitHub
// records a dismissal as the state of the dismissed review, and the machine user may dismiss
// reviews, so a dismissed request for changes does not bring an earlier approval back.
const deciding = new Set(['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED']);

// GitHub lists 100 files or reviews per page, and at most 3000 files of a pull request.
const perPage = 100;
const listedFiles = 3000;

/** The matchers of .github/risk-paths: one pattern a line, # for a comment. */
function riskPathMatchers(text) {
  return entryLines(text).map((pattern) => pathMatcher(pattern, '.github/risk-paths'));
}

/**
 * The maintainer's latest deciding review, or undefined without one.
 * @param {readonly { userId: number, state: string, commitId: string }[]} reviews in the order GitHub lists them
 */
export function latestMaintainerReview(reviews) {
  return reviews.filter(({ userId, state }) => userId === maintainer && deciding.has(state)).at(-1);
}

/** Whether the maintainer's latest deciding review approves the head commit. */
export function maintainerApproved(reviews, headSha) {
  const latest = latestMaintainerReview(reviews);
  return latest?.state === 'APPROVED' && latest.commitId === headSha;
}

// A later comment leaves a request standing. Only that reviewer's next decision clears it.
export function changeRequests(reviews) {
  const pending = new Set();
  for (const { userId, state } of reviews) {
    if (state === 'CHANGES_REQUESTED') pending.add(userId);
    else if (deciding.has(state)) pending.delete(userId);
  }
  return pending;
}

// A maintainer's objection or dismissal cannot be undone by the bot. A stale approval
// grants nothing, but does not prevent an independent review of the new head.
export function codeRabbitApproved(reviews, headSha) {
  const human = latestMaintainerReview(reviews);
  if (human && human.state !== 'APPROVED') return false;
  const latest = reviews.findLast(
    ({ userId, state }) => userId === codeRabbit && deciding.has(state),
  );
  return latest?.state === 'APPROVED' && latest.commitId === headSha;
}

// A dismissed review still happened, but cannot supply approval. Pending drafts do not count.
export function codeRabbitReviewed(reviews, headSha) {
  return reviews.some(
    ({ userId, state, commitId }) =>
      userId === codeRabbit &&
      commitId === headSha &&
      (state === 'COMMENTED' || deciding.has(state)),
  );
}

export function reviewRequest(sha) {
  return `@coderabbitai review\n\n<!-- northmes-review:${sha} -->`;
}

// Use a new reply, never the editable walkthrough which can describe an older head.
export function quotaReached(comments, sha) {
  const requested = comments.findLastIndex(
    ({ user, body, created_at, updated_at }) =>
      user?.id === agent &&
      !!created_at &&
      created_at === updated_at &&
      body?.trim() === reviewRequest(sha),
  );
  return (
    requested >= 0 &&
    comments
      .slice(requested + 1)
      .some(
        ({ user, body }) =>
          user?.id === codeRabbit &&
          body?.startsWith(
            '<!-- coderabbit-ai-generated:v1 -->\n\n<!-- This is an auto-generated reply by CodeRabbit -->\nYour included review limit is currently reached under our [Fair Usage Limits Policy]',
          ),
      )
  );
}

/**
 * The tier of a pull request, the reasons that made it high, and whether the gate passes.
 * `changedFiles` is the count GitHub reports; above what GitHub lists, `files` is not the whole
 * pull request.
 * @param {{ riskPaths: string, files: readonly string[], changedFiles?: number, listedCount?: number, body?: string, title?: string, authorId: number, reviews: readonly { userId: number, state: string, commitId: string }[], headSha: string }} pull
 * @returns {{ tier: 'low' | 'high', reasons: string[], ok: boolean, needsReview: boolean, humanApproved: boolean }}
 */
export function assessRisk({
  riskPaths,
  files,
  changedFiles = files.length,
  listedCount = files.length,
  authorId,
  reviews,
  headSha,
}) {
  const matchers = riskPathMatchers(riskPaths);
  const reasons = [];
  if (changedFiles > listedFiles) {
    reasons.push('changes more files than GitHub lists');
  } else if (changedFiles !== listedCount || !listedCount || !matchers.length) {
    reasons.push('has an incomplete file list or missing protection rules');
  } else {
    for (const file of files) {
      if (matchers.some((matcher) => matcher.test(file))) {
        reasons.push(`changes the high-risk path ${file}`);
      }
    }
  }
  if (authorId !== agent) {
    reasons.push('was not opened by northmes-agent');
  }
  const tier = reasons.length === 0 ? 'low' : 'high';
  const needsReview = authorId === agent && !codeRabbitReviewed(reviews, headSha);
  const humanApproved = maintainerApproved(reviews, headSha);
  const ok =
    !needsReview &&
    changeRequests(reviews).size === 0 &&
    (humanApproved || (tier === 'low' && codeRabbitApproved(reviews, headSha)));
  return { tier, reasons, ok, needsReview, humanApproved };
}

/**
 * Reads the pull request, its files and reviews through GitHub's REST API, and .github/risk-paths
 * from the default branch, so a pull request cannot change the paths that judge it.
 * @param {{
 *   fetch: (url: string, init: { headers: Record<string, string> }) => Promise<Response>,
 *   apiUrl: string,
 *   repository: string,
 *   token: string,
 *   pullNumber: number,
 * }} options
 * @returns {Promise<ReturnType<typeof assessRisk>>}
 */
export async function checkRisk({ fetch, apiUrl, repository, token, pullNumber }) {
  async function get(path, accept = 'application/vnd.github+json') {
    const response = await fetch(`${apiUrl}/${path}`, {
      headers: {
        accept,
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub answered ${response.status} to GET /${path}`);
    }
    return response.text();
  }

  async function list(path) {
    const items = [];
    for (let page = 1; ; page += 1) {
      const listed = JSON.parse(await get(`${path}?per_page=${perPage}&page=${page}`));
      items.push(...listed);
      if (listed.length < perPage) return items;
    }
  }

  const pull = JSON.parse(await get(`repos/${repository}/pulls/${pullNumber}`));
  const riskPaths = await get(
    `repos/${repository}/contents/.github/risk-paths?ref=${encodeURIComponent(pull.base.repo.default_branch)}`,
    'application/vnd.github.raw+json',
  );
  const entries =
    pull.changed_files > listedFiles
      ? []
      : await list(`repos/${repository}/pulls/${pullNumber}/files`);
  const files = entries.flatMap(({ filename, previous_filename }) =>
    previous_filename ? [filename, previous_filename] : [filename],
  );
  const reviews = (await list(`repos/${repository}/pulls/${pullNumber}/reviews`)).map(
    ({ user, state, commit_id }) => ({ userId: user?.id, state, commitId: commit_id }),
  );

  const result = assessRisk({
    riskPaths,
    files,
    changedFiles: pull.changed_files ?? -1,
    listedCount: entries.length,
    authorId: pull.user.id,
    reviews,
    headSha: pull.head.sha,
  });
  if (result.needsReview && result.humanApproved && changeRequests(reviews).size === 0) {
    const comments = await list(`repos/${repository}/issues/${pullNumber}/comments`);
    if (quotaReached(comments, pull.head.sha)) {
      return { ...result, ok: true, needsReview: false, quotaFallback: true };
    }
  }
  return result;
}

const eligibleRequirements =
  'Clear outstanding change requests and obtain CodeRabbit approval at Minimal or Low risk, or maintainer approval, on this commit (ADR 0095).';
const reviewRequirement =
  'Waiting for CodeRabbit review on this commit. Only a confirmed review limit with maintainer approval permits fallback. Clear outstanding change requests (ADR 0095).';

/** The job summary: the tier and why. */
export function summary({ tier, reasons, ok, needsReview = false, quotaFallback = false }) {
  const lines = [`Risk tier: **${tier}**`, ''];
  for (const reason of reasons) lines.push(`- The pull request ${reason}.`);
  if (needsReview || quotaFallback) {
    lines.push(
      quotaFallback
        ? 'CodeRabbit reported a review limit. The maintainer approved this commit.'
        : reviewRequirement,
    );
    return `${lines.join('\n')}\n`;
  }
  if (tier === 'low') {
    lines.push(ok ? 'CodeRabbit or the maintainer approved this commit.' : eligibleRequirements);
  } else {
    lines.push(
      '',
      ok
        ? 'The maintainer approved the head commit.'
        : 'The maintainer must approve this commit and outstanding change requests must be cleared (ADR 0095).',
    );
  }
  return `${lines.join('\n')}\n`;
}

// The job passes the pull request number, or on a merge_group event the queue branch that names
// it (ADR 0093), through the environment, never inside the run script. The workflow downloads this
// file and the ones it imports from the default branch. Any error fails the job with its message,
// so a gate that cannot judge a pull request never passes it.
if (import.meta.main) {
  try {
    const pullNumber = eventPullNumber({
      number: process.env.PR_NUMBER,
      queueRef: process.env.MERGE_GROUP_HEAD_REF,
    });
    if (pullNumber === undefined) {
      throw new Error('neither PR_NUMBER nor MERGE_GROUP_HEAD_REF names a pull request');
    }
    const result = await checkRisk({
      fetch,
      apiUrl: process.env.GITHUB_API_URL ?? 'https://api.github.com',
      repository: process.env.GITHUB_REPOSITORY ?? '',
      token: process.env.GITHUB_TOKEN ?? '',
      pullNumber,
    });
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `tier=${result.tier}\n`);
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary(result));
    }
    if (!result.ok) {
      console.log(
        errorAnnotation(
          result.needsReview
            ? reviewRequirement
            : result.tier === 'high'
              ? 'The maintainer must approve this commit and change requests must be cleared. See the job summary.'
              : eligibleRequirements,
        ),
      );
      process.exitCode = 1;
    }
  } catch (error) {
    console.log(errorAnnotation(`The risk gate could not judge this pull request: ${error}`));
    process.exitCode = 1;
  }
}
