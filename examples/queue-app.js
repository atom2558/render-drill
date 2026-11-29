import { randomUUID } from 'node:crypto';
import { json, listenLocal } from '../lib/http.js';

// An independent job API. The browser sees the public ticket, while a dispatch
// worker can resend the same command using the ticket's stable provider key.
async function startQueue(providerUrl) {
  const tickets = new Map();
  const server = await listenLocal(async (req, res) => {
    const [, collection, ref, action] = req.url.split('/');
    if (collection !== 'tickets' || !ref) return json(res, 404, {});
    let ticket = tickets.get(ref);
    if (req.method === 'POST' && action === 'dispatch') {
      if (!ticket) {
        ticket = { key: randomUUID(), label: 'Checking submission', render: null, download: null };
        tickets.set(ref, ticket);
      }
      if (!ticket.render) {
        let response;
        try {
          response = await fetch(providerUrl + '/renders', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'idempotency-key': ticket.key },
            body: JSON.stringify({ intent: ref }),
          });
        } catch {
          return json(res, 202, { label: ticket.label });
        }
        if (!response.ok) return json(res, 502, {});
        const record = await response.json();
        ticket.render = record.id;
        ticket.label = 'Rendering';
      }
      return json(res, 202, { label: ticket.label });
    }
    if (!ticket) return json(res, 404, {});
    if (req.method === 'POST' && action === 'sync') {
      const path = ticket.render ? '/renders/' + ticket.render : '/renders?intent=' + encodeURIComponent(ref);
      const result = await fetch(providerUrl + path);
      if (!result.ok) return json(res, 502, {});
      const record = await result.json();
      ticket.render = record.id;
      ticket.label = record.state === 'ready' ? 'Download available' : 'Rendering';
      ticket.download = record.output;
      return json(res, 200, { label: ticket.label });
    }
    if (req.method === 'GET' && !action) {
      return json(res, 200, { label: ticket.label, render: ticket.render, download: ticket.download });
    }
    json(res, 404, {});
  });
  return server;
}

export default async function createQueueAdapter({ providerUrl, intent }) {
  const app = await startQueue(providerUrl);
  const url = app.url + '/tickets/' + encodeURIComponent(intent);
  async function request(path, method) {
    const response = await fetch(url + path, { method });
    if (!response.ok) throw new Error('Ticket API returned ' + response.status);
    return response.json();
  }
  const labels = { 'Checking submission': 'unknown', Rendering: 'pending', 'Download available': 'settled' };
  return {
    submit: () => request('/dispatch', 'POST'),
    refresh: () => request('/sync', 'POST'),
    async view() {
      const ticket = await request('', 'GET');
      return { state: labels[ticket.label], jobId: ticket.render, output: ticket.download };
    },
    close: app.close,
  };
}
