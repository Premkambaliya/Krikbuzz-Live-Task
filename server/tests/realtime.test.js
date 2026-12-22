import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

process.env.USE_MEMORY_DB = 'true';
process.env.DEMO_SIMULATOR_ENABLED = 'false';

const { startServer } = await import('../src/index.js');

async function req(baseUrl, path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const messages = [];
    ws.on('message', (raw) => {
      try {
        messages.push(JSON.parse(raw.toString()));
      } catch {
        // Ignore
      }
    });
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

test('50-client WebSocket fan-out under 1s and reconnect replay order', async (t) => {
  const srv = await startServer({ port: 0, enableSimulator: false });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const wsBase = `ws://127.0.0.1:${srv.port}`;

  t.after(async () => {
    await srv.stop();
  });

  const adminLogin = await req(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@krikbuzz.live', password: 'Admin@123' },
  });
  const adminToken = adminLogin.data.token;

  // Connect 50 concurrent WebSocket clients
  const clients = await Promise.all(
    Array.from({ length: 50 }, () => connectWs(`${wsBase}/ws?matchId=demo`))
  );

  // Wait until all 50 receive the 'connected' handshake
  await new Promise((r) => setTimeout(r, 100));

  const startMs = Date.now();
  await req(baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { batterRuns: 6 },
  });

  // Poll up to 1000ms for all 50 clients to receive ball seq 1
  const deadline = startMs + 1000;
  let allReceived = false;
  while (Date.now() < deadline) {
    allReceived = clients.every((c) =>
      c.messages.some((m) => m.type === 'ball' && m.seq === 1)
    );
    if (allReceived) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  const elapsedMs = Date.now() - startMs;

  assert.equal(allReceived, true, `All 50 clients should receive seq=1 within 1000ms (took ${elapsedMs}ms)`);
  assert.ok(elapsedMs < 1000, `Fan-out took ${elapsedMs}ms, expected < 1000ms`);

  // Close the 50 clients
  for (const c of clients) {
    c.ws.close();
  }

  // Test reconnect replay: bowl seq 2, 3, 4 while client is disconnected
  for (let i = 0; i < 3; i += 1) {
    await req(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { batterRuns: 1 },
    });
  }

  // Reconnect with since=1 AND immediately bowl seq=5 concurrently
  const reconnectPromise = connectWs(`${wsBase}/ws?matchId=demo&since=1`);
  const bowl5Promise = req(baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { batterRuns: 4 },
  });

  const [reconnected] = await Promise.all([reconnectPromise, bowl5Promise]);

  // Wait briefly for seq 5 to arrive
  const replayDeadline = Date.now() + 1000;
  while (Date.now() < replayDeadline) {
    const seqs = reconnected.messages.filter((m) => m.type === 'ball').map((m) => m.seq);
    if (seqs.includes(5)) break;
    await new Promise((r) => setTimeout(r, 20));
  }

  const receivedSeqs = reconnected.messages
    .filter((m) => m.type === 'ball')
    .map((m) => m.seq);

  assert.deepEqual(receivedSeqs, [2, 3, 4, 5]);
  reconnected.ws.close();
});
