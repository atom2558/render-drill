import { createHash, randomUUID } from 'node:crypto';
import { startProvider } from './provider.js';

/** Exercise one logical render through a trusted local application adapter. */
export async function runRenderDrill(createApp) {
  const provider = await startProvider();
  const intent = 'render-' + randomUUID();
  const timeline = [];
  const checks = [];
  let app;

  function check(id, passed, expected) {
    checks.push({ id, passed: Boolean(passed), expected });
  }

  async function observe(phase) {
    const raw = await app.view();
    const view = { state: raw?.state ?? null, jobId: raw?.jobId ?? null, output: raw?.output ?? null };
    const { accepts, submissions } = provider.evidence();
    timeline.push({ phase, view, accepts: accepts.length, submissions: submissions.length });
    return view;
  }

  try {
    app = await createApp({ providerUrl: provider.url, intent });
    await app.submit();
    const lost = await observe('response lost');
    const first = provider.evidence();
    const job = first.accepts[0];
    check('lost-after-accept', first.submissions[0]?.reply === 'dropped' &&
      first.submissions.length === 1 && job?.intent === intent,
      'First action reached the provider once and its reply was dropped');
    check('uncertain-on-loss', lost.state === 'unknown' && lost.output === null,
      'User sees unknown with no output after the lost response');

    await app.submit();
    const retry = await observe('user retries');
    function pending(view) {
      return job && view.state === 'pending' && view.jobId === job.id && view.output === null;
    }
    check('safe-retry-state', (retry.state === 'unknown' && retry.output === null) || pending(retry),
      'Retry remains unknown or identifies the original pending job');

    await app.refresh();
    const active = await observe('reconciled');
    check('pending-before-release', pending(active), 'Reconciliation identifies the original pending job with no output');

    provider.settle();
    await app.refresh();
    const done = await observe('provider settled');
    function settled(view) {
      return job && view.state === 'settled' && view.jobId === job.id && view.output === job.output;
    }
    check('confirmed-output', settled(done), 'Settled view identifies the accepted job and its exact frame');
    let frame = null;
    if (settled(done)) {
      const response = await fetch(provider.url + job.output);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (response.ok && response.headers.get('content-type') === 'image/svg+xml' && bytes.length > 0) {
        frame = { path: job.output, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
      }
    }
    check('readable-frame', frame !== null, 'Confirmed output serves the generated local SVG');
    await app.submit();
    await app.refresh();
    const repeated = await observe('revisited');
    check('stable-result', settled(repeated), 'Repeated user action and refresh retain the original frame');

    const evidence = provider.evidence();
    check('one-accept', evidence.accepts.length === 1 && job?.intent === intent,
      'Exactly one provider acceptance for the entire run');
    return { scenario: 'accepted-response-lost', intent, passed: checks.every(item => item.passed),
      timeline, checks, frame, ...evidence };
  } finally {
    try { await app?.close?.(); } finally { await provider.close(); }
  }
}
