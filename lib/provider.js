import { randomUUID } from 'node:crypto';
import { json, listenLocal } from './http.js';

export async function startProvider() {
  const jobs = [];
  const submissions = [];
  const keys = new Map();

  function status(job) {
    return { id: job.id, state: job.state, output: job.state === 'ready' ? job.output : null };
  }

  const server = await listenLocal(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'POST' && url.pathname === '/renders') {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4096) return json(res, 413, { error: 'Request too large' });
      }
      let intent;
      try { intent = JSON.parse(body)?.intent; } catch { /* validated below */ }
      if (typeof intent !== 'string' || !intent || intent.length > 256) {
        return json(res, 400, { error: 'Expected a nonempty intent up to 256 characters' });
      }
      const key = req.headers['idempotency-key'];
      const previous = key && keys.get(key);
      if (previous && previous.intent !== intent) return json(res, 409, { error: 'Key conflict' });
      let job = previous;
      if (!job) {
        const id = randomUUID();
        const output = '/frames/' + randomUUID() + '.svg';
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#' + id.slice(0, 6) + '"/></svg>';
        job = { intent, id, output, svg, state: 'processing' };
        jobs.push(job);
        if (key) keys.set(key, job);
      }
      const drop = submissions.length === 0;
      submissions.push({ intent, jobId: job.id, accepted: !previous, reply: drop ? 'dropped' : 'sent' });
      if (drop) {
        // Both the job and its generated frame exist before the transport fault.
        res.destroy();
        return;
      }
      return json(res, previous ? 200 : 202, status(job));
    }
    if (req.method === 'GET' && url.pathname === '/renders') {
      const job = jobs.find(item => item.intent === url.searchParams.get('intent'));
      return job ? json(res, 200, status(job)) : json(res, 404, { error: 'Unknown intent' });
    }
    if (req.method === 'GET') {
      const job = jobs.find(item => '/renders/' + item.id === url.pathname);
      if (job) return json(res, 200, status(job));
      const frame = jobs.find(item => item.output === url.pathname && item.state === 'ready');
      if (frame) {
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        return res.end(frame.svg);
      }
    }
    json(res, 404, { error: 'Unknown route' });
  });
  return {
    ...server,
    settle() { for (const job of jobs) job.state = 'ready'; },
    evidence() {
      return {
        submissions: submissions.map(entry => ({ ...entry })),
        accepts: jobs.map(({ intent, id, state, output }) => ({ intent, id, state, output })),
      };
    },
  };
}
