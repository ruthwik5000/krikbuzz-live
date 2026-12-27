# Krikbuzz Live — Real-Time Cricket Match Centre

Full-stack MERN match centre for the always-live `demo` T20 match (**Mumbai Monsoon vs Delhi Heat**), powered by Express, MongoDB Atlas/Compass, native WebSockets (`ws`), React + Vite, and Groq LLM (`openai/gpt-oss-20b`).

## Live Links

- **Live App (Vercel):** https://krikbuzz-live67.vercel.app
- **Backend API (Render):** https://krikbuzz-live-api-0gio.onrender.com/api/health
- **GitHub Repository:** https://github.com/ruthwik5000/krikbuzz-live

> *Note: The Render free tier may take ~30–50 seconds to wake up after 15 minutes of inactivity.*

## Features

- **Auth & Roles:** Signup/login with `bcryptjs` password hashing, `HS256` JWT Bearer auth, rate limits, security headers (`CSP`, `nosniff`, `DENY`), and server-enforced `fan`/`admin` roles.
- **Live Match Feed & Replay:** Sequenced deliveries stored in MongoDB (`matchId: 'demo'`, unique `seq` index), 2.5s simulator loop, synchronous WebSocket fan-out, and zero-gap reconnect replay via `ws.queue`.
- **Match Pulse & What-If Simulator:** Real-time win probability tug-of-war, 20-ball swing sparkline, Pressure Index (`0–100`), and interactive scenario simulation (`+6 Six`, `+W Wicket`, `3 Dots`, `Big Ov (+16)`, `Collapse (4/2W)`).
- **Predictions & Leaderboard:** Over predictions (`0-5`, `6-10`, `11+`), serialized lock queue (no race with the simulator), unique per-fan-per-over index, `10/3/0` scoring, and live leaderboard.
- **Fan Chat:** Realtime broadcasts with timestamps, `5 messages / 10s` rate limit (`429`), English/Hindi/Hinglish abuse moderation (`422`), and one-tap stadium cheer chips.
- **AI Commentary, Ask & Innings Summary:**
  - Non-blocking one-line commentary per ball (rejects any LLM output with digits; lively deterministic fallback).
  - **Ask the Match** with 13 grounded intents + Groq intent classifier (`temperature: 0`), voice input (`en-IN`), and strict refusal for unknown questions.
  - **AI Innings Summary** with 3 grounded highlights broadcast at the end of every innings (`GET /api/matches/:id/summary`).
- **Ball Lens:** Tap any delivery to inspect before/after score, over total, and exact outcome.
- **Bonus / PWA:** Installable offline-ready scorecard PWA (`manifest.webmanifest`, `sw.js`), voice Ask, and browser **Wicket Alerts** notifications toggle.

## Run Locally

1. Configure `server/.env` from `server/.env.example` with `MONGO_URI`, a strong 32+ char `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optional `LLM_API_KEY` + `LLM_MODEL` (Groq).
2. Build the client and start the server:
   ```sh
   cd client && npm install && npm run build
   cd ../server && npm install && npm start
   ```
   Open `http://localhost:4000` (health check: `http://localhost:4000/api/health`).
3. For frontend hot reload during dev: run `npm run dev` in `client` (`http://localhost:5173` proxies `/api` and `/ws` to port `4000`).

## Tests

```sh
cd server
npm test               # Fast offline unit tests (scoring, predictions, pulse, highlights)
npm run test:contract  # Full API contract + 50-client WS fan-out (<1s) + reconnect replay
```

## API Contract

- `GET /api/health` → `{ status: "ok", db: "connected" }`
- `POST /api/auth/signup`, `POST /api/auth/login` → `{ token, user }`
- `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>`
- `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/pulse`, `GET /api/matches/:id/summary`
- `WS /ws?matchId=demo&since=<seq>`
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`
- `GET / POST /api/matches/:id/chat`, `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)

## Test Logins & Roles

- **Fan account:** Sign up directly in the app (`Sign in → Create an account`) with any valid email and 6+ character password. Fans can predict overs, chat, and ask questions.
- **Admin account:** Seeded automatically on server startup from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables (never hardcoded or committed). Admin accounts see the **Bowl Ball** button and can call `POST /api/matches/demo/simulate`.

## Feature Status

| Requirement | Status | Notes |
| --- | --- | --- |
| **M1** Auth & roles (`fan` / `admin`) | ✅ Complete | `bcryptjs`, `HS256` JWT, rate limits, security headers |
| **M2** Sequenced live feed & scorecard | ✅ Complete | Unique `(matchId, seq)`, legal-ball overs, CRR, `b. <bowler>` |
| **M3** Realtime WS (<1s) & reconnect replay | ✅ Complete | 50-client test: `min=202ms avg=203ms max=204ms`; `ws.queue` replay |
| **M4** Predictions & leaderboard | ✅ Complete | Serialized lock, unique per-over index, `10/3/0` scoring |
| **M5** Fan chat (rate limit + AI mod) | ✅ Complete | Realtime timestamps, `5/10s` (`429`), English/Hindi/Hinglish mod (`422`) |
| **M6** AI commentary & grounded Ask | ✅ Complete | Non-blocking Groq commentary, 13 Ask intents + refusal guardrails |
| **M7** Responsive mobile UI & a11y | ✅ Complete | Full-width desktop + 5-tab mobile dock, states, `aria-live`, reduced-motion |
| **G1** Redis Pub/Sub (2 instances) | ⏭️ Documented | Architecture trade-off & scale plan in [ARCHITECTURE.md](./ARCHITECTURE.md) |
| **G2** AI innings summary (3 highlights) | ✅ Complete | Stored in `inningssummaries`, broadcast on innings end |
| **Bonus** Offline PWA scorecard | ✅ Complete | `manifest.webmanifest`, `sw.js`, caches shell & last scorecard |
| **Bonus** Voice "Ask the match" | ✅ Complete | Browser `SpeechRecognition` (`en-IN`) |
| **Bonus** Wicket push notifications | ✅ Complete | Header **Alerts** toggle via `Notification` / Service Worker API |
| **Unique** Match Pulse & What-If Simulator | ✅ Complete | Live win %, 20-ball sparkline, Pressure Index, instant scenario buttons |

## AI Usage Log

- **Runtime AI (in-app):** Groq API (`openai/gpt-oss-20b`) powers (1) non-blocking 1-line ball commentary (digits rejected, deterministic fallback), (2) English/Hindi/Hinglish chat moderation (`temperature: 0`), (3) Ask-the-Match intent classification into allowlisted tokens (`temperature: 0`), and (4) 3-bullet innings summaries validated against computed facts.
- **Development assistance:** Used AI coding assistant (Antigravity) during review, bug fixing (extra ball numbering, `POST /simulate`, CORS/CSP headers, rate limiting, test suite authoring), visual asset generation (`stadium-hero.jpg`, `wicket-action.jpg`, `fans-crowd.jpg`), and documentation drafting. All code, tests, deployments, and secrets configuration were verified end-to-end against live MongoDB Atlas, Groq, Render, and Vercel.

## Architecture & Walkthrough Notes

- **How a reconnecting fan gets missed balls:** The client passes `?since=<lastSeq>`. On connect, the server immediately initializes `ws.queue = []` to buffer any live deliveries arriving mid-query, replays every MongoDB ball with `seq > lastSeq` in ascending order, flushes `ws.queue` (deduping with `b.seq <= ws.sent`), clears `ws.queue`, and emits `{ type: "synced" }`.
- **How we stop the AI from inventing stats:** Commentary only receives `{ batter, bowler, event }`, rejects any response containing digits, and falls back to deterministic lines. Ask uses the LLM *only* to classify into an allowlisted intent token (`temperature: 0`); every stat is computed in Node directly from MongoDB `balls`, and out-of-scope questions are refused. Innings summaries validate a strict 3-string JSON array against computed match facts.
- **What breaks first at 100,000 fans:** (1) Single-node in-memory `wss.clients` broadcast loop, memory, and OS open sockets/ports; (2) repeated MongoDB reads per ball (scorecard/replay/summary); (3) MongoDB Atlas M0 throughput/connection limits. **Fix:** scale out behind a load balancer using Redis Pub/Sub for WS fan-out, cache latest match state & scorecard in Redis, serve static assets via CDN, and use MongoDB read replicas / TTL pruning.
