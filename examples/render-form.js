// This small form controller exposes the same state its render card reads.
export function renderForm({ providerUrl, intent }, { retryUnknown = false } = {}) {
  let card = { state: 'idle', jobId: null, output: null };
  let submission;

  async function readJob(response) {
    if (!response.ok) throw new Error('Render lookup returned ' + response.status);
    const job = await response.json();
    card = { state: job.state === 'ready' ? 'settled' : 'pending', jobId: job.id, output: job.output };
  }
  async function send() {
    let response;
    try {
      response = await fetch(providerUrl + '/renders', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ intent }),
      });
    } catch {
      card = { state: 'unknown', jobId: null, output: null };
      return;
    }
    await readJob(response);
  }
  return {
    async submit() {
      if (submission) return submission;
      if (card.state !== 'idle' && !(retryUnknown && card.state === 'unknown')) return;
      submission = send();
      try { await submission; } finally { submission = undefined; }
    },
    async refresh() {
      const path = card.jobId ? '/renders/' + card.jobId : '/renders?intent=' + encodeURIComponent(intent);
      await readJob(await fetch(providerUrl + path));
    },
    view() { return { ...card }; },
  };
}

export default renderForm;
