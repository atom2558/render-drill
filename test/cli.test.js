import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function cli(...args) {
  return spawnSync(process.execPath, ['bin/render-drill.js', ...args], { cwd: root, encoding: 'utf8' });
}

test('demo exit verifies positive and negative controls and emits machine-readable evidence', () => {
  const result = cli('demo', '--json');
  assert.equal(result.status, 0, result.stderr);
  const reports = JSON.parse(result.stdout);
  assert.deepEqual(reports.map(r => [r.name, r.passed, r.submissions.length, r.accepts.length]),
    [['naive', false, 2, 2], ['form', true, 1, 1], ['queue', true, 2, 1]]);
  assert.match(reports[2].frame.sha256, /^[a-f0-9]{64}$/);
});

test('single-target CLI returns the actual failing gate', () => {
  const result = cli('check', 'naive');
  assert.equal(result.status, 1);
  assert.match(result.stdout, /FAIL one-accept/);
});

test('CLI loads a local project adapter by path', () => {
  const result = cli('check', './examples/queue-app.js', '--json');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout)[0].passed, true);
});

test('invalid command reports a usage error', () => {
  const result = cli('check');
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Usage/);
});
