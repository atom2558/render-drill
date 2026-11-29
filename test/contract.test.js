import test from 'node:test';
import assert from 'node:assert/strict';
import { runRenderDrill } from 'render-drill';
import corrected from '../examples/render-form.js';
import naive from '../examples/naive-form.js';
import queue from '../examples/queue-app.js';

test('blind retry accepts the same user intent twice', async () => {
  const run = await runRenderDrill(naive);
  assert.equal(run.passed, false);
  assert.equal(run.accepts.length, 2);
  assert.equal(new Set(run.accepts.map(job => job.intent)).size, 1);
  assert.ok(run.checks.some(check => check.id === 'one-accept' && !check.passed));
});

for (const [name, app, requests] of [['render form', corrected, 1], ['queued API', queue, 2]]) {
  test(name + ' survives a lost reply and repeated user actions', async () => {
    const run = await runRenderDrill(app);
    assert.equal(run.passed, true, JSON.stringify(run.checks));
    assert.equal(run.accepts.length, 1);
    assert.equal(run.submissions.length, requests);
    assert.equal(run.submissions[0].reply, 'dropped');
    assert.equal(run.timeline[0].view.state, 'unknown');
    assert.equal(run.timeline[2].view.state, 'pending');
    assert.equal(run.timeline[3].view.state, 'settled');
    assert.equal(run.timeline[4].view.output, run.accepts[0].output);
  });
}
