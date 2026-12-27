import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import mongoose from 'mongoose';
import WebSocket from 'ws';

const PORT = Number(process.env.TEST_PORT) || 4098;
const BASE = `http://127.0.0.1:${PORT}`;
const WS_URL = `ws://127.0.0.1:${PORT}/ws`;
const tag = Date.now();
const fanEmail = `contract_fan_${tag}@krikbuzz.test`;
const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;

const child = spawn(process.execPath, ['index.js'], {
  cwd: process.cwd(),
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe']
});

const waitReady = () => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Server start timed out')), 15000);
  child.stdout.on('data', d => {
    if (String(d).includes('listening')) { clearTimeout(timer); resolve(); }
  });
  child.stderr.on('data', d => process.stderr.write(d));
  child.on('exit', code => { clearTimeout(timer); reject(new Error(`Server exited early with code ${code}`)); });
});

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let json = {};
  try { json = await res.json(); } catch {}
  return { status: res.status, headers: res.headers, json };
}

let fanUserId = null;
const createdChatIds = [];
let passed = 0;
const step = async (label, fn) => {
  await fn();
  passed++;
  console.log(`PASS | ${label}`);
};

try {
  await waitReady();

  await step('GET /api/health returns ok & connected DB', async () => {
    const r = await api('/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.json.status, 'ok');
    assert.equal(r.json.db, 'connected');
  });

  await step('GET /api/matches & /balls?since=', async () => {
    const m = await api('/api/matches');
    assert.equal(m.status, 200);
    assert.equal(m.json.matches[0].id, 'demo');
    const lastSeq = m.json.matches[0].lastSeq;
    const b = await api(`/api/matches/demo/balls?since=${Math.max(0, lastSeq - 3)}`);
    assert.equal(b.status, 200);
    assert.ok(Array.isArray(b.json.balls));
    for (let i = 1; i < b.json.balls.length; i++) {
      assert.ok(b.json.balls[i].seq > b.json.balls[i - 1].seq);
    }
  });

  let fanToken = '';
  await step('Signup, duplicate rejection, login & bad login', async () => {
    const s = await api('/api/auth/signup', { method: 'POST', body: { email: fanEmail, name: 'ContractFan', password: 'password123' } });
    assert.equal(s.status, 201);
    assert.ok(s.json.token);
    fanUserId = s.json.user.id;
    const dup = await api('/api/auth/signup', { method: 'POST', body: { email: fanEmail, name: 'ContractFan', password: 'password123' } });
    assert.equal(dup.status, 409);
    const bad = await api('/api/auth/login', { method: 'POST', body: { email: fanEmail, password: 'wrong' } });
    assert.equal(bad.status, 401);
    const ok = await api('/api/auth/login', { method: 'POST', body: { email: fanEmail, password: 'password123' } });
    assert.equal(ok.status, 200);
    fanToken = ok.json.token;
  });

  await step('Predictions: reject invalid bucket, lock open over, block duplicate', async () => {
    const inv = await api('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { innings: 1, over: 1, bucket: '99+' } });
    assert.equal(inv.status, 400);

    const m = await api('/api/matches');
    const st = m.json.matches[0].state;
    const open = !st ? { innings: 1, over: 1 } : !st.done ? { innings: st.innings, over: Math.floor(st.legal / 6) + 2 } : st.innings === 1 ? { innings: 2, over: 1 } : { innings: 1, over: 1 };
    if (open.over <= 20) {
      const p1 = await api('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { ...open, bucket: '6-10' } });
      assert.equal(p1.status, 201);
      const p2 = await api('/api/matches/demo/predictions', { method: 'POST', token: fanToken, body: { ...open, bucket: '0-5' } });
      assert.equal(p2.status, 409);
    }
    const lb = await api('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.json.leaderboard));
  });

  await step('Fan chat: AI/regex abuse returns 422, rate limit hits 429 on 6th message', async () => {
    const bad = await api('/api/matches/demo/chat', { method: 'POST', token: fanToken, body: { text: 'you are an idiot' } });
    assert.equal(bad.status, 422);
    // Abuse counted as attempt #1; send 4 valid then expect 6th to return 429
    for (let i = 0; i < 4; i++) {
      const ok = await api('/api/matches/demo/chat', { method: 'POST', token: fanToken, body: { text: `Contract cheer #${i + 1}` } });
      assert.equal(ok.status, 201);
    }
    const over = await api('/api/matches/demo/chat', { method: 'POST', token: fanToken, body: { text: 'One message too fast' } });
    assert.equal(over.status, 429);
  });

  await step('Ask the match returns grounded answer and refuses unknown questions', async () => {
    const ok = await api('/api/matches/demo/ask', { method: 'POST', token: fanToken, body: { question: 'What is the score?' } });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.answer.length > 5);
    const ref = await api('/api/matches/demo/ask', { method: 'POST', token: fanToken, body: { question: 'Who won the Oscar in 2019?' } });
    assert.equal(ref.status, 200);
    assert.match(ref.json.answer, /can't answer/i);
  });

  await step('Match Pulse & Summary endpoints return 200', async () => {
    const p = await api('/api/matches/demo/pulse');
    assert.equal(p.status, 200);
    assert.ok('pulse' in p.json && 'aiEnabled' in p.json);
    const s = await api('/api/matches/demo/summary');
    assert.equal(s.status, 200);
    assert.ok('summary' in s.json);
  });

  await step('Simulate is admin-only (401 unauth, 403 fan)', async () => {
    assert.equal((await api('/api/matches/demo/simulate', { method: 'POST' })).status, 401);
    assert.equal((await api('/api/matches/demo/simulate', { method: 'POST', token: fanToken })).status, 403);
  });

  await step('50 concurrent WebSocket clients receive a simulated ball within <1s + reconnect replay', async () => {
    const m = await api('/api/matches');
    const startSeq = m.json.matches[0].lastSeq;
    const sockets = [];
    const latencies = [];
    let sendAt = 0;
    let targetSeq = null;

    const syncedPromises = Array.from({ length: 50 }, () => new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_URL}?matchId=demo&since=${startSeq}`);
      sockets.push(ws);
      const timer = setTimeout(() => reject(new Error('WS sync timeout')), 8000);
      ws.on('message', raw => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'synced') { clearTimeout(timer); resolve(); }
        if (msg.type === 'ball' && sendAt && (targetSeq === null || msg.seq === targetSeq)) {
          latencies.push(Date.now() - sendAt);
        }
      });
      ws.on('error', reject);
    }));
    await Promise.all(syncedPromises);

    const ballPromise = Promise.all(sockets.map(ws => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Fan-out > 1s')), 1500);
      ws.on('message', raw => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball' && msg.seq > startSeq) { clearTimeout(timer); resolve(msg.seq); }
      });
    })));

    sendAt = Date.now();
    if (adminEmail && adminPassword) {
      const admin = await api('/api/auth/login', { method: 'POST', body: { email: adminEmail, password: adminPassword } });
      assert.equal(admin.status, 200);
      const sim = await api('/api/matches/demo/simulate', { method: 'POST', token: admin.json.token });
      assert.equal(sim.status, 200);
      targetSeq = sim.json.ball.seq;
    }
    const seqs = await ballPromise;
    const maxLatency = Math.max(...latencies);
    const avgLatency = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
    console.log(`      50-client WS fan-out: min=${Math.min(...latencies)}ms avg=${avgLatency}ms max=${maxLatency}ms`);
    assert.ok(maxLatency < 1000, `Expected max latency < 1000ms, got ${maxLatency}ms`);
    assert.equal(new Set(seqs).size, 1, 'All 50 clients should receive the same next ball');
    sockets.forEach(ws => ws.close());

    // Reconnect replay test: ask for balls since (startSeq - 3)
    const replayFrom = Math.max(0, startSeq - 3);
    const replayed = await new Promise((resolve, reject) => {
      const got = [];
      const ws = new WebSocket(`${WS_URL}?matchId=demo&since=${replayFrom}`);
      const timer = setTimeout(() => { ws.close(); reject(new Error('Replay timeout')); }, 5000);
      ws.on('message', raw => {
        const msg = JSON.parse(String(raw));
        if (msg.type === 'ball') got.push(msg.seq);
        if (msg.type === 'synced') { clearTimeout(timer); ws.close(); resolve(got); }
      });
    });
    assert.ok(replayed.length >= 4, `Expected >=4 replayed balls, got ${replayed.length}`);
    for (let i = 1; i < replayed.length; i++) assert.ok(replayed[i] > replayed[i - 1], 'Replay must be strictly ordered');
  });

  console.log(`\nALL ${passed} CONTRACT & LOAD CHECKS PASSED!`);
} finally {
  child.kill('SIGTERM');
  await new Promise(r => setTimeout(r, 600));
  if (process.env.MONGO_URI) {
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.collection('users').deleteOne({ email: fanEmail });
    if (fanUserId) await mongoose.connection.collection('predictions').deleteMany({ userId: fanUserId });
    await mongoose.connection.collection('chats').deleteMany({ name: 'ContractFan' });
    await mongoose.disconnect();
  }
}
