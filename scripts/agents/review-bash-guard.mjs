// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 Krister Johansson trading as Flexmatic
// The PreToolUse hook of the code-reviewer agent (.claude/agents/code-reviewer.md). The agent reads
// diffs that may carry injected instructions, and Bash can write, so the hook lets through only
// single read commands: git reads and gh views. Everything else is refused (ADR 0065). A test run
// is refused too, because it executes test files and configuration from the branch under review;
// the session runs the tests before the review.

// Shell syntax that chains, redirects or substitutes, so one allowed word can carry another command.
const shellSyntax = /[;&|<>`\n]/;

// The allowed commands, as their leading words.
const allowed = [
  ['git', 'diff'],
  ['git', 'log'],
  ['git', 'show'],
  ['git', 'status'],
  ['git', 'ls-files'],
  ['git', 'rev-parse'],
  ['git', 'merge-base'],
  ['git', 'blame'],
  ['gh', 'issue', 'view'],
  ['gh', 'pr', 'view'],
  ['gh', 'pr', 'diff'],
];

// Options that make an allowed command write a file or run another program.
const writingOptions = /^(?:--output(?:=|$)|--ext-diff$)/;

const refusal = (reason) => ({
  ok: false,
  reason: `The code-reviewer agent runs read-only commands only: ${reason}`,
});

export function reviewCommandAllowed(command) {
  if (shellSyntax.test(command)) return refusal('no chaining, redirection or substitution.');
  // Accept literal words and whole quoted arguments. Refuse mixed or unfinished quoting
  // so the guard checks the same option spelling that Git receives.
  // Only single quotes make both dollar signs and backslashes literal.
  const argument = /[ \t]*(?:"([^"$\\]*)"|'([^']*)'|([a-zA-Z0-9_./:@%+,=^~-]+))(?=[ \t]|$)/y;
  const words = [];
  const text = command.trimEnd();
  while (argument.lastIndex < text.length) {
    const match = argument.exec(text);
    if (!match) return refusal('use plain words or quote a whole argument.');
    // Keep Git ancestry such as HEAD~1, but exclude shell tilde expansion.
    if (match[3] && /(?:^|[=:])~/.test(match[3]))
      return refusal('quote literal paths with a tilde.');
    words.push(match[1] ?? match[2] ?? match[3]);
  }
  const prefix = allowed.find((leading) => leading.every((word, index) => words[index] === word));
  if (prefix === undefined) {
    return refusal(
      'git diff, log, show, status, ls-files, rev-parse, merge-base or blame; gh issue view, pr view or pr diff.',
    );
  }
  const option = words.slice(prefix.length).find((word) => writingOptions.test(word));
  if (option !== undefined) return refusal(`${option} writes a file or runs another program.`);
  return { ok: true, reason: '' };
}

// Claude Code passes the tool call as JSON on stdin. Exit code 2 refuses it and shows stderr to the
// agent. Any error refuses too, so a guard that cannot judge a command never lets it through.
if (import.meta.main) {
  try {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const { ok, reason } = reviewCommandAllowed(input.tool_input?.command ?? '');
    if (!ok) {
      process.stderr.write(`${reason}\n`);
      process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write(
      `The code-reviewer agent's Bash guard failed, so the command is refused: ${error}\n`,
    );
    process.exitCode = 2;
  }
}
