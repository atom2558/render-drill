#!/usr/bin/env node
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runRenderDrill } from '../lib/contract.js';
import form from '../examples/render-form.js';
import naive from '../examples/naive-form.js';
import queue from '../examples/queue-app.js';

const examples = new Map([['naive', naive], ['form', form], ['queue', queue]]);
const usage = [
  'Usage: render-drill [demo] [--json]',
  '       render-drill check <naive|form|queue|./local-adapter.mjs> [--json]',
  'Exit codes: 0 pass (demo: all expected verdicts), 1 contract violation, 2 usage or adapter error.',
].join('\n');

function print(report) {
  console.log('\n' + report.name + '  ' + (report.passed ? 'PASS' : 'FAIL'));
  console.table(report.timeline.map(({ phase, view, submissions, accepts }) => ({
    phase, state: view.state, submissions, accepts, output: view.output ?? '—',
  })));
  for (const check of report.checks.filter(item => !item.passed)) {
    console.log('  FAIL ' + check.id + ' — ' + check.expected);
  }
}

async function main(args) {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) {
    console.log(usage);
    return 0;
  }
  const json = args.at(-1) === '--json';
  if (json) args.pop();
  const [command = 'demo', target] = args;
  const demo = command === 'demo' && args.length <= 1;
  if (!demo && (command !== 'check' || args.length !== 2 || target.startsWith('-'))) {
    throw new Error(usage);
  }
  let entries;
  if (demo) entries = [...examples];
  else {
    const adapter = examples.get(target) ?? (await import(pathToFileURL(resolve(target)).href)).default;
    if (typeof adapter !== 'function') throw new Error('Adapter must default-export a factory');
    entries = [[target, adapter]];
  }
  const reports = [];
  for (const [name, factory] of entries) {
    const report = { name, ...await runRenderDrill(factory) };
    reports.push(report);
    if (!json) print(report);
  }
  if (json) console.log(JSON.stringify(reports, null, 2));
  if (!demo) return reports[0].passed ? 0 : 1;
  const [blind, ...corrected] = reports;
  const reproduced = !blind.passed && blind.accepts.length === 2 &&
    blind.checks.some(item => item.id === 'one-accept' && !item.passed);
  const ok = reproduced && corrected.every(report => report.passed);
  if (!json) console.log(ok ? '\nDemo verified: blind retry duplicated the job; both recovery examples passed.' : '\nDemo regression.');
  return ok ? 0 : 1;
}

try { process.exitCode = await main(process.argv.slice(2)); }
catch (error) { console.error(error.message); process.exitCode = 2; }
