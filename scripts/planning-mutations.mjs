// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// Advisory pilot for plan 18. Each change runs alone against a disposable copy of the domain.
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const changes = [
  ['late at equality', 'float', 'slackElapsedS < 0', 'slackElapsedS <= 0'],
  ['exclude zero float', 'float', 'totalFloatWorkingS <= 0', 'totalFloatWorkingS < 0'],
  ['last setup', 'float', 'Math.min(...placed.map', 'Math.max(...placed.map'],
  ['no free time', 'workload', 'freeS: Math.max(0, availableS - loadedS)', 'freeS: 0'],
  ['round down utilization', 'workload', 'Math.round((loadedS', 'Math.floor((loadedS'],
  [
    'exclude day start',
    'workload',
    'parts.anchorMs >= bucket.fromMs',
    'parts.anchorMs > bucket.fromMs',
  ],
  [
    'exclude shift end',
    'workload',
    'parts.anchorMs <= bucket.toMs',
    'parts.anchorMs < bucket.toMs',
  ],
  [
    'ignore midnight',
    'calendar/calendar',
    'order.deadlineTime ??',
    "(order.deadlineTime === '00:00' ? undefined : order.deadlineTime) ??",
  ],
  [
    'split touching windows',
    'calendar/windows',
    'window.fromMs <= last.toMs',
    'window.fromMs < last.toMs',
  ],
  ['include window end', 'calendar/windows', 'window.toMs <= atMs', 'window.toMs < atMs'],
];

function cases(report) {
  return report.testResults.flatMap((file) =>
    file.assertionResults.map((test) => ({
      ...test,
      key: JSON.stringify([file.name, test.fullName]),
    })),
  );
}

export function classify(baseline, report, status) {
  const tests = cases(report);
  const keys = (rows) => JSON.stringify(rows.map((test) => test.key).sort());
  if (
    !tests.length ||
    keys(tests) !== keys(cases(baseline)) ||
    tests.some((test) => !['passed', 'failed'].includes(test.status))
  )
    return { outcome: 'error' };
  const failures = tests.filter((test) => test.status === 'failed');
  if (status === 0 && report.success && !failures.length) return { outcome: 'survived' };
  if (
    status === 1 &&
    !report.success &&
    failures.length &&
    failures.every(
      (test) =>
        test.failureMessages.length &&
        test.failureMessages.every((message) => message.startsWith('AssertionError:')),
    )
  )
    return { outcome: 'detected', failures: failures.map((test) => test.fullName) };
  return { outcome: 'error' };
}

function run(root) {
  const file = join(root, 'results.json');
  rmSync(file, { force: true });
  const { status, error, stderr } = spawnSync(
    process.execPath,
    [
      resolve('node_modules/vitest/vitest.mjs'),
      'run',
      'test/',
      '--reporter=json',
      `--outputFile=${file}`,
    ],
    { cwd: root, encoding: 'utf8', timeout: 60000 },
  );
  if (error || status === null || status > 1) throw error ?? new Error(stderr || 'Runner stopped');
  return { status, report: JSON.parse(readFileSync(file, 'utf8')) };
}

function pilot(root) {
  const domain = resolve('modules/planning/domain');
  for (const name of ['src', 'test', 'fixtures', 'package.json']) {
    cpSync(join(domain, name), join(root, name), {
      recursive: true,
      filter: (src) => {
        if (lstatSync(src).isSymbolicLink()) throw new Error(`Unexpected link: ${src}`);
        return true;
      },
    });
  }
  symlinkSync(join(domain, 'node_modules'), join(root, 'node_modules'), 'junction');
  const { status, report: baseline } = run(root);
  if (classify(baseline, baseline, status).outcome !== 'survived')
    throw new Error('Run the unmodified domain tests and resolve baseline failures first.');
  console.log(`Baseline: ${cases(baseline).length} passing tests`);
  for (const [name, module, from, to] of changes) {
    const file = join(root, 'src', `${module}.ts`);
    const source = readFileSync(file, 'utf8');
    const start = Date.now();
    try {
      if (source.split(from).length !== 2) throw new Error('Expected one matching expression');
      writeFileSync(file, source.replace(from, to));
      const { report, status } = run(root);
      const result = classify(baseline, report, status);
      console.log(JSON.stringify({ name, ...result, ms: Date.now() - start }));
      if (result.outcome === 'error') process.exitCode = 1;
    } catch (error) {
      console.error(
        JSON.stringify({ name, outcome: 'error', ms: Date.now() - start, message: error.message }),
      );
      process.exitCode = 1;
    } finally {
      writeFileSync(file, source);
    }
  }
}

if (import.meta.main) {
  const root = mkdtempSync(join(tmpdir(), 'northmes-mutations-'));
  try {
    pilot(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
