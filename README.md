# Render Drill

A render can start even when its submit request ends in a network error. Render Drill exercises your app through that ambiguity and checks its user-facing job state against a fictional provider's independent acceptance ledger.

## Run the local tool

With Node.js 22 or newer, unpack or clone the source, enter its directory, and run:

```sh
npm start
```

The demo uses Node built-ins and an ephemeral HTTP server on IPv4 loopback. It needs no install step, GPU, model, account, credits or internet service. You can also run `node bin/render-drill.js` directly.

| Example | Recovery after the lost reply | Submit requests | Provider accepts | Verdict |
| --- | --- | ---: | ---: | --- |
| Naive render form | User retries an unkeyed POST | 2 | 2 | FAIL |
| Corrected render form | Keeps the original intent and looks it up | 1 | 1 | PASS |
| Ticket API with dispatch worker | Resends with the ticket's stable idempotency key | 2 | 1 | PASS |

The terminal report shows the user-visible state, cumulative requests and accepts at each step. Each run creates fresh job and frame IDs. To save the detailed report, including the provider ledger, every check and the confirmed SVG digest:

```sh
node bin/render-drill.js demo --json > render-drill-report.json
node bin/render-drill.js check naive    # expected exit 1
node bin/render-drill.js check form     # expected exit 0
node bin/render-drill.js check queue    # expected exit 0
npm test
```

A single `check` exits 0 for a pass, 1 for a contract violation, and 2 for an invocation or adapter error. The demonstration exits 0 when it reproduces the expected failure and both passing examples. JSON output is an array with one report per target.

## What the contract observes

1. Dispatch one logical render. The provider records the acceptance, generates a small SVG and destroys the HTTP response before sending headers. The app has no receipt and shows `unknown` with no output.
2. Repeat the user action for the same intent. The app may stay `unknown` or show `pending` with the original job ID. The provider keeps every distinct acceptance, including accidental duplicates.
3. Refresh from the provider. The user must now see the original job as `pending`, with no output available.
4. Release the completed frame and refresh. The app must show `settled` with the original job ID and exact output path. The runner retrieves that frame over HTTP and records its byte count and SHA-256.
5. Submit the same user action and refresh again. The original result must survive. Exactly one job may have been accepted across the whole run.

The provider ledger is private to the runner. The app receives a base URL and an intent ID. It can learn job and output IDs only through the public protocol. A new provider and ledger are created for each invocation.

## Use the package in an existing app

From the Render Drill source, create a local package:

```sh
npm pack --offline
```

In the consuming application's directory, install the tarball using its actual path:

```sh
npm install --save-dev --offline --no-audit --no-fund /path/to/render-drill-0.1.0.tgz
```

Write a small ESM adapter that boots your app in test mode with the supplied provider URL. Return the following methods. Each method may be async.

| Method | Responsibility |
| --- | --- |
| `submit()` | Exercise the same user's render action with the same intent every time. Resolve after the app handles the submission or transport error. |
| `refresh()` | Exercise the app's ordinary reconciliation path, such as refreshing a status page or draining a test worker. Resolve after its state update. |
| `view()` | Read the state the user can observe. Return `{ state, jobId, output }`. Use `null` for absent fields, and map the app's vocabulary to `unknown`, `pending` or `settled`. |
| `close()` | Optional. Shut down the test app and its worker resources. |

The following adapter illustrates the integration points. Replace the app import and methods with your own local test app. For a complete working implementation, see the [ticket API adapter](examples/queue-app.js) or [form controller](examples/render-form.js).

```js
// render-adapter.mjs
import { startTestApp } from './my-app/test-support.js';

export default async function createAdapter({ providerUrl, intent }) {
  const app = await startTestApp({ renderProviderUrl: providerUrl });
  return {
    submit: () => app.requestRender(intent),
    refresh: () => app.refreshRender(intent),
    async view() {
      const card = await app.getUserRenderCard(intent);
      return { state: card.state, jobId: card.providerJobId, output: card.framePath };
    },
    close: () => app.close(),
  };
}
```

Run the installed binary with `npm exec --offline -- render-drill check ./render-adapter.mjs`, or gate your existing test suite using the public package export:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { runRenderDrill } from 'render-drill';
import createAdapter from './render-adapter.mjs';

test('one render survives a lost acknowledgement', async () => {
  const result = await runRenderDrill(createAdapter);
  assert.ok(result.passed, JSON.stringify(result.checks.filter(c => !c.passed)));
});
```

The runner returns observations for contract failures and rejects on adapter or harness errors. It closes owned resources before resolving, so frame paths in the report identify a past run.

### Fictional provider protocol

All paths are relative to the injected `providerUrl`.

| Operation | Behavior |
| --- | --- |
| `POST /renders` | Send JSON `{"intent":"..."}`. An unkeyed call creates a new job each time. The first valid submission commits and loses its response. Later new accepts return 202. |
| `Idempotency-Key` on submit | Repeating the same key and intent returns the original job (200). Reusing a key for another intent returns 409. |
| `GET /renders?intent=...` | Returns the earliest accepted job for the intent, or 404. |
| `GET /renders/<id>` | Returns the job by ID, or 404. |
| `GET /frames/<token>.svg` | Returns the generated SVG only after release. |

A normal job response is `{ id, state, output }`. Provider state is `processing` with a null output or `ready` with the frame path. Only the runner controls release. The form uses intent lookup. The independently implemented ticket service exposes its own HTTP dispatch, synchronization and status endpoints and uses keyed redelivery.

## Scope of v0.1

The result covers one ordered, in-memory scenario and five sampled user observations. Adapters must run trusted local code, direct render traffic to the injected endpoint and await their work at each step. This version does not enforce a timeout for a stuck adapter or inspect activity after teardown. Restart durability, concurrent processes, webhooks and the correctness of a production provider's idempotency or lookup guarantees are outside its coverage. A provider accept is one locally created job. Billing, provider certification and actual media model behavior are outside the measurement.

Related projects cover other parts of this problem. AgentFaultLab exercises lost acknowledgements in tool-using agents. pytest-obligation checks background-work obligations. aimock provides a fal-compatible queue for mock media workflows. [AgentFaultLab](https://github.com/vahapogut/agent-fault-lab) · [pytest-obligation](https://github.com/gigaverse-app/pytest-obligation) · [aimock](https://aimock.copilotkit.dev/fal-ai/)

## License

MIT. See [LICENSE](LICENSE).
