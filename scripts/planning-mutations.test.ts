// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
import { expect, it } from 'vitest';
import { classify } from './planning-mutations.mjs';

const passed = { fullName: 'GT1', status: 'passed', failureMessages: [] };
const report = (test: { fullName: string; status: string; failureMessages: string[] }) => ({
  success: test.status === 'passed',
  testResults: [{ name: 'float.test.ts', assertionResults: [test] }],
});

it('#1131 never credits missing cases, runner errors or timeouts as evidence', () => {
  const baseline = report(passed);
  expect(classify(baseline, report({ ...passed, fullName: 'GT2' }), 0).outcome).toBe('error');
  expect(classify(baseline, baseline, null).outcome).toBe('error');
  expect(
    classify(
      baseline,
      report({ ...passed, status: 'failed', failureMessages: ['Error: Test timed out'] }),
      1,
    ).outcome,
  ).toBe('error');
});

it('#1131 distinguishes a surviving change from an assertion failure', () => {
  const baseline = report(passed);
  expect(classify(baseline, baseline, 0)).toEqual({ outcome: 'survived' });
  const failed = {
    ...passed,
    status: 'failed',
    failureMessages: ['AssertionError: expected 61 to be 60'],
  };
  expect(classify(baseline, report(failed), 1)).toEqual({ outcome: 'detected', failures: ['GT1'] });
});
