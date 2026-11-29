import http from 'node:http';

export function json(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(value));
}

// Each run owns its sockets, including the one closed before the first reply.
export async function listenLocal(handle) {
  const server = http.createServer((request, response) => {
    Promise.resolve().then(() => handle(request, response)).catch(() => {
      if (response.headersSent) response.destroy();
      else json(response, 500, { error: 'Local fixture handler failed' });
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    close() {
      return new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
    },
  };
}
