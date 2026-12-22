import test from 'node:test';
import assert from 'node:assert/strict';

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

test('Full API contract: auth, roles, live balls, predictions, chat moderation & rate limit, ask', async (t) => {
  const srv = await startServer({ port: 0, enableSimulator: false });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  t.after(async () => {
    await srv.stop();
  });

  // 1. Health check
  const health = await req(baseUrl, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  // 2. Auth signup (attempting role escalation must still force 'fan')
  const signup = await req(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'fan1@example.com',
      password: 'password123',
      name: 'Fan One',
      role: 'admin',
    },
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.role, 'fan');
  const fanToken = signup.data.token;

  // Login as fan
  const fanLogin = await req(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'fan1@example.com', password: 'password123' },
  });
  assert.equal(fanLogin.status, 200);
  assert.ok(fanLogin.data.token);

  // Login as seeded admin
  const adminLogin = await req(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@krikbuzz.live', password: 'Admin@123' },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminToken = adminLogin.data.token;

  // 3. Matches list includes demo
  const matchesRes = await req(baseUrl, '/api/matches');
  assert.equal(matchesRes.status, 200);
  assert.ok(matchesRes.data.matches.some((m) => m.id === 'demo'));

  // 4. Simulate is admin-only
  const unauthSim = await req(baseUrl, '/api/matches/demo/simulate', { method: 'POST', body: {} });
  assert.equal(unauthSim.status, 401);

  const fanSim = await req(baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: fanToken,
    body: {},
  });
  assert.equal(fanSim.status, 403);

  // 5. Predictions: fan predicts over 1 before over 1 starts -> 201; duplicate -> 409
  const predOver1 = await req(baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '6-10' },
  });
  assert.equal(predOver1.status, 201);

  const dupPred = await req(baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '11+' },
  });
  assert.equal(dupPred.status, 409);

  // Admin bowls 1 ball in over 1 -> over 1 is now locked!
  const ball1 = await req(baseUrl, '/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { batterRuns: 4 },
  });
  assert.equal(ball1.status, 201);
  assert.equal(ball1.data.ball.seq, 1);

  // Second fan tries to predict over 1 AFTER over 1 started -> 409 locked
  const fan2Signup = await req(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email: 'fan2@example.com', password: 'password123', name: 'Fan Two' },
  });
  const fan2Token = fan2Signup.data.token;

  const lockedPred = await req(baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fan2Token,
    body: { innings: 1, over: 1, bucket: '0-5' },
  });
  assert.equal(lockedPred.status, 409);

  // Fan 2 predicts over 2 ('0-5') while over 1 is in progress
  const fan2Over2 = await req(baseUrl, '/api/matches/demo/predictions', {
    method: 'POST',
    token: fan2Token,
    body: { innings: 1, over: 2, bucket: '0-5' },
  });
  assert.equal(fan2Over2.status, 201);

  // Complete over 1 (5 more legal balls of 1 run each => total over 1 runs = 4 + 5 = 9 => bucket '6-10' => Fan One gets 10 pts!)
  for (let i = 0; i < 5; i += 1) {
    const b = await req(baseUrl, '/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { batterRuns: 1 },
    });
    assert.equal(b.status, 201);
  }

  // Check balls?since=3 returns seq 4, 5, 6
  const ballsSince3 = await req(baseUrl, '/api/matches/demo/balls?since=3');
  assert.equal(ballsSince3.status, 200);
  assert.deepEqual(
    ballsSince3.data.balls.map((b) => b.seq),
    [4, 5, 6]
  );

  // Check leaderboard shows Fan One with 10 points
  const lbRes = await req(baseUrl, '/api/matches/demo/leaderboard');
  assert.equal(lbRes.status, 200);
  const fanOneRow = lbRes.data.leaderboard.find((r) => r.userName === 'Fan One');
  assert.ok(fanOneRow);
  assert.equal(fanOneRow.points, 10);

  // 6. Fan chat: moderation (422) and rate limit (5 msgs / 10s -> 6th returns 429)
  const abusiveChat = await req(baseUrl, '/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'You are fucking trash' },
  });
  assert.equal(abusiveChat.status, 422);

  for (let i = 1; i <= 5; i += 1) {
    const chatOk = await req(baseUrl, '/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: `Great shot #${i}!` },
    });
    assert.equal(chatOk.status, 201);
  }
  const chatRateLimited = await req(baseUrl, '/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'Message 6 should be rate limited' },
  });
  assert.equal(chatRateLimited.status, 429);

  // 7. Ask the Match: grounded answer + refusal
  const askScorer = await req(baseUrl, '/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'Who is the top scorer?' },
  });
  assert.equal(askScorer.status, 200);
  assert.ok(askScorer.data.answer.length > 0);
  assert.equal(askScorer.data.refused, false);

  const askWeather = await req(baseUrl, '/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the temperature and weather forecast?' },
  });
  assert.equal(askWeather.status, 200);
  assert.equal(askWeather.data.refused, true);
});
