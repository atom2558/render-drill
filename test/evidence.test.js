import test from 'node:test';
import assert from 'node:assert/strict';
import { runRenderDrill } from 'render-drill';
import form from '../examples/render-form.js';
import { startProvider } from '../lib/provider.js';

function changeView(transform) {
  return options => {
    const app = form(options);
    return { ...app, view: () => transform(app.view()) };
  };
}

test('a single acceptance cannot mask premature success', async () => {
  const run = await runRenderDrill(changeView(view =>
    view.state === 'unknown' ? { ...view, state: 'settled' } : view));
  assert.equal(run.accepts.length, 1);
  assert.equal(run.passed, false);
  assert.equal(run.checks.find(c => c.id === 'uncertain-on-loss').passed, false);
  assert.equal(run.checks.find(c => c.id === 'confirmed-output').passed, true);
});

test('substituting another frame fails even with the right job and state', async () => {
  const run = await runRenderDrill(changeView(view =>
    view.state === 'settled' ? { ...view, output: '/frames/wrong.svg' } : view));
  assert.equal(run.passed, false);
  assert.equal(run.checks.find(c => c.id === 'confirmed-output').passed, false);
  assert.equal(run.frame, null);
});

test('an app with no provider traffic cannot pass', async () => {
  const run = await runRenderDrill(() => ({
    submit() {}, refresh() {}, view: () => ({ state: 'unknown' }),
  }));
  assert.equal(run.passed, false);
  assert.equal(run.accepts.length, 0);
  assert.equal(run.checks.find(c => c.id === 'lost-after-accept').passed, false);
});

test('key conflicts preserve the original job and its frame is gated until settlement', async t => {
  const provider = await startProvider();
  t.after(() => provider.close());
  function submit(intent) {
    return fetch(provider.url + '/renders', {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'ticket-1' },
      body: JSON.stringify({ intent }),
    });
  }
  await assert.rejects(submit('first'));
  assert.equal((await submit('other')).status, 409);
  const replay = await submit('first');
  const status = await replay.json();
  assert.equal(replay.status, 200);
  assert.equal(status.output, null);
  const { accepts } = provider.evidence();
  assert.equal(accepts.length, 1);
  assert.equal(accepts[0].id, status.id);
  const frameUrl = provider.url + accepts[0].output;
  assert.equal((await fetch(frameUrl)).status, 404);
  provider.settle();
  assert.match(await (await fetch(frameUrl)).text(), /^<svg /);
});

test('adapter failure propagates and releases the provider', async () => {
  let providerUrl;
  let closed = false;
  await assert.rejects(runRenderDrill(options => {
    providerUrl = options.providerUrl;
    return { submit() { throw new Error('form unavailable'); }, close() { closed = true; } };
  }), /form unavailable/);
  assert.ok(closed);
  await assert.rejects(fetch(providerUrl));
});
