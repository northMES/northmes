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
    const approvals = config.reviews?.auto_approvals;
    expect(approvals?.enabled).toBe(true);
    expect(approvals?.max_merge_risk).toBe('low');
    expect(approvals?.approve_on_skipped_review).toBe(false);
    expect(approvals?.allow_author_approval).toBe(false);
    expect(config.reviews).not.toHaveProperty('request_changes_workflow');
    expect(config.reviews).not.toHaveProperty('allow_author_approval');
  });

  it('ADR0095 reviews every push without waiting for a high-risk label', () => {
    expect(config.reviews?.auto_review?.enabled).toBe(true);
    expect(config.reviews?.auto_review?.auto_incremental_review).toBe(true);
    expect(config.reviews?.auto_review?.auto_pause_after_reviewed_commits).toBe(0);
    expect(config.reviews?.auto_review?.labels).toBeUndefined();
    expect(config.reviews?.auto_review?.ignore_usernames).not.toContain('northmes-agent');
  });
});
