import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { User, Ball } from './models.js';
import { nextBall } from './scoring.js';
import { mount, afterBall, Prediction } from './features.js';

const { MONGO_URI, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, PORT = 4000 } = process.env;
if (!MONGO_URI || !JWT_SECRET) throw new Error('Set MONGO_URI and JWT_SECRET');
const isMongoUrl = MONGO_URI.startsWith('mongodb://') || MONGO_URI.startsWith('mongodb+srv://');
if (!isMongoUrl) throw new Error('MONGO_URI must start with mongodb:// or mongodb+srv://');
if (JWT_SECRET.length < 32 || JWT_SECRET === 'change-me') {
  console.warn('Warning: JWT_SECRET should be a random string of at least 32 characters in production.');
}

const makeRateLimit = ({ windowMs, max, keyFn, message }) => {
  const store = new Map();
  return (req, res, next) => {
    const now = Date.now();
    if (store.size > 500) {
      for (const [k, hits] of store) {
        const kept = hits.filter(t => now - t < windowMs);
        if (kept.length) store.set(k, kept); else store.delete(k);
      }
    }
    const key = keyFn(req);
    const recent = (store.get(key) || []).filter(t => now - t < windowMs);
    if (recent.length >= max) return res.status(429).json({ error: message });
    store.set(key, [...recent, now]);
    next();
  };
};
const DUMMY_HASH = await bcrypt.hash('invalid-password-timing-guard', 10);
const signupMax = Number(process.env.SIGNUP_RATE_MAX) || 60;
const signupLimit = makeRateLimit({
  windowMs: 15 * 60 * 1000, max: signupMax,
  keyFn: req => req.ip || 'unknown',
  message: 'Too many signup attempts. Please try again later.'
});
const loginLimit = makeRateLimit({
  windowMs: 15 * 60 * 1000, max: 60,
  keyFn: req => `${req.ip || 'unknown'}:${typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''}`,
  message: 'Too many login attempts. Please wait a few minutes.'
});
const cleanText = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self' https: http: ws: wss:; frame-ancestors 'none'; base-uri 'self'");
  next();
});
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
  }
  next();
});
app.use(express.json({ limit: '10kb' }));
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
const session = u => ({
  token: jwt.sign({ id: u.id, role: u.role }, JWT_SECRET, { expiresIn: '7d', algorithm: 'HS256' }),
  user: { id: u.id, email: u.email, name: u.name, role: u.role }
});
const auth = role => (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'Log in first' });
    req.user = jwt.verify(header.slice(7), JWT_SECRET, { algorithms: ['HS256'] });
  }
  catch { return res.status(401).json({ error: 'Log in first' }); }
  if (role && req.user.role !== role) return res.status(403).json({ error: 'Not allowed' });
  next();
};

app.get('/api/health', (req, res) => res.json({ status: 'ok', db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' }));
app.post('/api/auth/signup', signupLimit, wrap(async (req, res) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const name = cleanText(req.body?.name, 40);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 6 || password.length > 72)
    return res.status(400).json({ error: 'Valid email, name (up to 40 chars) and a 6–72 character password are required' });
  try {
    res.status(201).json(session(await User.create({ email, name, hash: await bcrypt.hash(password, 10) })));
  } catch (e) {
    if (e.code !== 11000) throw e;
    res.status(409).json({ error: 'Email already registered' });
  }
}));
app.post('/api/auth/login', loginLimit, wrap(async (req, res) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password || password.length > 72)
    return res.status(401).json({ error: 'Wrong email or password' });
  const user = await User.findOne({ email });
  const ok = await bcrypt.compare(password, user?.hash || DUMMY_HASH);
  if (!user || !ok)
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json(session(user));
}));

const last = () => Ball.findOne({ matchId: 'demo' }).sort({ seq: -1 }).lean();
const since = (matchId, seq, max = 2000) =>
  Ball.find({ matchId, seq: { $gt: Math.max(0, Number(seq) || 0) } }, { _id: 0, __v: 0 })
    .sort({ seq: 1 }).limit(max).lean();

app.get('/api/matches', wrap(async (req, res) => {
  const b = await last();
  res.json({ matches: [{ id: 'demo', title: 'Mumbai Monsoon v Delhi Heat', lastSeq: b?.seq || 0, state: b?.state || null }] });
}));
app.get('/api/matches/:id/balls', wrap(async (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'No such match' });
  res.json({ balls: await since('demo', req.query.since, 2000) });
}));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const send = (ws, b) => {
  if (b.seq <= ws.sent || ws.readyState !== 1) return;
  ws.sent = b.seq;
  ws.send(JSON.stringify({ ...b, type: 'ball' }));
};
wss.on('connection', async (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  ws.matchId = q.get('matchId');
  if (ws.matchId !== 'demo') { ws.close(1008, 'Unknown match'); return; }
  ws.sent = Math.max(0, Number(q.get('since')) || 0);
  ws.isAlive = true;
  ws.queue = []; // hold live balls until replay is done
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});
  try {
    (await since(ws.matchId, ws.sent, 2000)).forEach(b => send(ws, b));
    ws.queue.forEach(b => send(ws, b));
    ws.queue = null;
    ws.send(JSON.stringify({ type: 'synced' }));
  } catch { ws.close(1011); }
});
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);
wss.on('close', () => clearInterval(heartbeat));

let chain = Promise.resolve(); // one writer at a time keeps seq in order
const serial = fn => {
  const job = chain.then(fn);
  chain = job.catch(() => {});
  return job;
};
const broadcast = m => {
  for (const ws of wss.clients) if (ws.matchId === 'demo' && ws.readyState === 1) ws.send(JSON.stringify(m));
};
const bowl = () => serial(async () => {
    const prev = await last();
    const doc = await Ball.create({ ...nextBall(prev?.state), matchId: 'demo', seq: (prev?.seq || 0) + 1, at: new Date() });
    const { _id, __v, ...b } = doc.toObject();
    for (const ws of wss.clients) if (ws.matchId === 'demo') ws.queue ? ws.queue.push(b) : send(ws, b);
    await afterBall(b, broadcast);
    return b;
});
app.post('/api/matches/:id/simulate', auth('admin'), wrap(async (req, res) => {
  if (req.params.id !== 'demo') return res.status(404).json({ error: 'No such match' });
  res.json({ ball: await bowl() });
}));

mount(app, { auth, wrap, broadcast, serial });
app.use(express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/dist')));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: 'Request failed' });
});

await mongoose.connect(MONGO_URI);
await Prediction.init(); await Ball.init(); await User.init();
if (ADMIN_EMAIL && ADMIN_PASSWORD)
  await User.updateOne({ email: ADMIN_EMAIL.toLowerCase() },
    { name: 'Admin', role: 'admin', hash: await bcrypt.hash(ADMIN_PASSWORD, 10) }, { upsert: true });
server.listen(PORT, () => console.log(`Krikbuzz Live listening on ${PORT}`));
const simTimer = setInterval(() => {
  if (mongoose.connection.readyState === 1) bowl().catch(console.error);
}, 2500);
const shutdown = async () => {
  clearInterval(simTimer);
  clearInterval(heartbeat);
  for (const ws of wss.clients) ws.close(1001, 'Server shutting down');
  await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
