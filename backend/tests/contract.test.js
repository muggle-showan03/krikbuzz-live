import { describe, it, expect, beforeAll } from 'vitest';

const API_URL = process.env.API_URL || 'http://localhost:5000';
const uniqueEmail = `testfan_${Date.now()}@example.com`;
let fanToken = '';

async function request(path, options = {}) {
  const { headers, ...rest } = options;
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('Krikbuzz Live — API Contract Tests', () => {
  beforeAll(async () => {
    const { status } = await request('/api/health');
    if (status !== 200) {
      throw new Error(`Backend is not running at ${API_URL}. Start it with "npm run dev" first.`);
    }
  });

  it('GET /api/health returns 200 ok', async () => {
    const { status, data } = await request('/api/health');
    expect(status).toBe(200);
    expect(data.status).toBe('ok');
  });

  it('POST /api/auth/signup creates a fan user and rejects duplicate email', async () => {
    const first = await request('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name: 'Test Fan', email: uniqueEmail, password: 'password123' }),
    });
    expect(first.status).toBe(201);
    expect(first.data.token).toBeTruthy();
    expect(first.data.user.role).toBe('fan');
    fanToken = first.data.token;

    const duplicate = await request('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name: 'Test Fan', email: uniqueEmail, password: 'password123' }),
    });
    expect(duplicate.status).toBe(409);
  });

  it('POST /api/auth/login succeeds with valid password and returns 401 on wrong password', async () => {
    const ok = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: uniqueEmail, password: 'password123' }),
    });
    expect(ok.status).toBe(200);
    expect(ok.data.token).toBeTruthy();

    const bad = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: uniqueEmail, password: 'wrongpassword' }),
    });
    expect(bad.status).toBe(401);
  });

  it('POST /api/matches/demo/simulate rejects missing token (401) and fan role (403)', async () => {
    const noAuth = await request('/api/matches/demo/simulate', { method: 'POST' });
    expect(noAuth.status).toBe(401);

    const fanAttempt = await request('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    expect(fanAttempt.status).toBe(403);
  });

  it('GET /api/matches and /balls return live match data', async () => {
    const matches = await request('/api/matches');
    expect(matches.status).toBe(200);
    expect(matches.data.matches.length).toBeGreaterThan(0);

    const balls = await request('/api/matches/demo/balls?since=0');
    expect(balls.status).toBe(200);
    expect(Array.isArray(balls.data.balls)).toBe(true);
  }, 15_000);

  it('POST /api/matches/demo/predictions validates bucket, locks past overs, and blocks duplicates', async () => {
    const authHeaders = { Authorization: `Bearer ${fanToken}` };

    // Invalid bucket -> 400
    const badBucket = await request('/api/matches/demo/predictions', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ innings: 1, over: 19, bucket: '99+' }),
    });
    expect(badBucket.status).toBe(400);

    // Valid future over -> 201 (Wait if on over 19/20, use past over lock test cleanly)
    const matches = await request('/api/matches');
    const demo = matches.data.matches.find((m) => m.id === 'demo');
    const currentOver = Math.floor(demo.legalBalls / 6) + 1;
    const targetOver = Math.min(20, currentOver + 2);

    // Started over -> 400 locked
    if (demo.legalBalls > 0) {
      const locked = await request('/api/matches/demo/predictions', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ innings: demo.currentInnings, over: currentOver, bucket: '0-5' }),
      });
      expect(locked.status).toBe(400);
    }

    const created = await request('/api/matches/demo/predictions', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ innings: demo.currentInnings, over: targetOver, bucket: '6-10' }),
    });
    expect(created.status).toBe(201);

    // Duplicate prediction for same over -> 409
    const duplicate = await request('/api/matches/demo/predictions', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ innings: demo.currentInnings, over: targetOver, bucket: '0-5' }),
    });
    expect(duplicate.status).toBe(409);
  });

  it('GET /api/matches/demo/leaderboard returns ranked array', async () => {
    const { status, data } = await request('/api/matches/demo/leaderboard');
    expect(status).toBe(200);
    expect(Array.isArray(data.leaderboard)).toBe(true);
  });

  it('POST /api/matches/demo/chat rejects abusive text (422) and enforces rate limit (429)', async () => {
    const authHeaders = { Authorization: `Bearer ${fanToken}` };

    const abusive = await request('/api/matches/demo/chat', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ text: 'You are an idiot' }),
    });
    expect(abusive.status).toBe(422);

    // Send 6 rapid messages; 6th must return 429
    const statuses = [];
    for (let i = 1; i <= 6; i++) {
      const res = await request('/api/matches/demo/chat', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ text: `Go team #${i}` }),
      });
      statuses.push(res.status);
    }
    expect(statuses[5]).toBe(429);
  }, 15_000);

  it('POST /api/matches/demo/ask answers supported stats and refuses unsupported questions', async () => {
    const supported = await request('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the current run rate?' }),
    });
    expect(supported.status).toBe(200);
    expect(supported.data.supported).toBe(true);

    const unsupported = await request('/api/matches/demo/ask', {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the temperature inside the stadium?' }),
    });
    expect(unsupported.status).toBe(200);
    expect(unsupported.data.supported).toBe(false);
  }, 15_000);
});
