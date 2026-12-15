// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface CodeRabbitConfig {
  reviews?: {
    auto_approvals?: Record<string, unknown>;
    auto_review?: Record<string, unknown>;
  };
}

const root = fileURLToPath(new URL('../../', import.meta.url));

const config = parse(readFileSync(`${root}.coderabbit.yaml`, 'utf8')) as CodeRabbitConfig;

describe('.coderabbit.yaml', () => {
  it('ADR0095 only reviewed commits at Minimal or Low risk qualify, with no author override', () => {
    expect(config.reviews?.auto_approvals).toEqual({
      enabled: true,
      max_merge_risk: 'low',
      approve_on_skipped_review: false,
      allow_author_approval: false,
    });
    expect(config.reviews).not.toHaveProperty('request_changes_workflow');
    expect(config.reviews).not.toHaveProperty('allow_author_approval');
  });

  it('ADR0095 reviews every push without waiting for a high-risk label', () => {
    expect(config.reviews?.auto_review).toMatchObject({
      enabled: true,
      auto_incremental_review: true,
      auto_pause_after_reviewed_commits: 0,
    });
    expect(config.reviews?.auto_review?.labels).toBeUndefined();
    expect(config.reviews?.auto_review?.ignore_usernames).not.toContain('northmes-agent');
  });
});
