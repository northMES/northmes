// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { describe, expect, it } from 'vitest';
import { assertEligible, mergeMutation } from './auto-merge.mjs';

const pull = { authorId: 345317483, baseRef: 'main', fromFork: false };

describe('ADR0099 auto-merge under the main ruleset', () => {
  it('ADR0099 refuses forks and missing head repositories', () => {
    for (const fromFork of [true, undefined]) {
      expect(() => assertEligible({ ...pull, fromFork })).toThrow(/fork/);
    }
  });

  it('ADR0099 refuses a different or missing base', () => {
    for (const baseRef of ['feat/planning-board-rows', undefined]) {
      expect(() => assertEligible({ ...pull, baseRef })).toThrow(/main/);
    }
  });

  it('ADR0099 refuses a pull request that northmes-agent did not open', () => {
    expect(() => assertEligible({ ...pull, authorId: 24939000 })).toThrow(/northmes-agent/);
  });

  it('ADR0099 accepts a local agent branch targeting main', () => {
    expect(() => assertEligible(pull)).not.toThrow();
  });

  it('ADR0099 waits for GitHub approval even when the merge state is clean', () => {
    for (const decision of ['REVIEW_REQUIRED', 'CHANGES_REQUESTED', null]) {
      expect(mergeMutation('clean', true, decision).mutation).toBe('enablePullRequestAutoMerge');
    }
  });

  it('ADR0093 a clean pull request goes into the merge queue where the base has one, is squash-merged where it has none yet, and any other one gets auto-merge, which enqueues it when ready', () => {
    expect(mergeMutation('clean', true, 'APPROVED')).toEqual({
      mutation: 'enqueuePullRequest',
      now: true,
      query: expect.stringContaining(
        'enqueuePullRequest(input: { pullRequestId: $id, expectedHeadOid: $sha })',
      ),
    });
    expect(mergeMutation('clean', false, 'APPROVED')).toEqual({
      mutation: 'mergePullRequest',
      now: true,
      query: expect.stringContaining(
        'mergePullRequest(input: { pullRequestId: $id, mergeMethod: SQUASH, expectedHeadOid: $sha })',
      ),
    });
    for (const state of ['blocked', 'behind', 'unstable', 'unknown', 'dirty']) {
      for (const queue of [true, false]) {
        expect(mergeMutation(state, queue, 'APPROVED')).toEqual({
          mutation: 'enablePullRequestAutoMerge',
          now: false,
          query: expect.stringContaining(
            'enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH, expectedHeadOid: $sha })',
          ),
        });
      }
    }
  });
});
