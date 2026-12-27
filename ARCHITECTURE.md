# Architecture — Krikbuzz Live

## System Diagram

```mermaid
flowchart LR
  subgraph Client["Client (React + Vite PWA on Vercel)"]
    UI["Live UI, Match Pulse, Scorecard, Predict, Fans, Ask"]
    SW["Service Worker (offline scorecard cache)"]
    NOTIF["Browser Notification API (wicket alerts)"]
  end

  subgraph Server["API & Realtime Hub (Express + ws on Render)"]
    REST["REST API (/api/*)"]
    WS["WebSocket Hub (/ws?matchId=demo&since=seq)"]
    SIM["2.5s Demo Ball Simulator"]
    SER["Serialized Write Queue (serial)"]
    PULSE["Match Pulse Engine (Win % + Pressure)"]
    AI["Async Groq LLM Worker (openai/gpt-oss-20b)"]
  end

  subgraph Data["Persistence & External"]
    DB[("MongoDB Atlas (crease_live)")]
    GROQ["Groq Chat Completions API"]
  end

  UI -- "HTTPS REST + Bearer JWT" --> REST
  UI -- "WSS live fan-out & replay" --> WS
  UI <--> SW
  UI --> NOTIF

  SIM --> SER
  REST -- "Predictions lock" --> SER
  SER --> DB
  SER -- "Broadcast ball" --> WS
  SER -- "Non-blocking" --> AI
  AI --> GROQ
  AI -- "Save commentary / summary" --> DB
  AI -- "Broadcast updates" --> WS
  REST --> DB
  REST --> PULSE
  WS -- "Replay seq > lastSeq" --> DB
```

## Data Model (MongoDB Collections)

1. **`users`**
   - `email` (String, unique, lowercase, required)
   - `name` (String, max 40 chars)
   - `hash` (`bcryptjs` hash, cost 10)
   - `role` (`'fan' | 'admin'`, default `'fan'`)
2. **`balls`** *(unique compound index `{ matchId: 1, seq: 1 }`)*
   - `matchId` (`'demo'`), `seq` (monotonic Integer), `cycle` (Integer), `innings` (`1 | 2`), `over` (`1..20`)
   - `batter`, `bowler`, `runs`, `extra` (`null | 'wide' | 'noball'`), `wicket` (Boolean)
   - `state` (snapshot: `{ cycle, innings, runs, wickets, legal, striker, other, target, done }`)
   - `at` (Date), `commentary` (String, populated asynchronously)
   - Pruning policy: after cycle `> 2` finishes, deliveries older than `cycle - 1` are deleted to keep Atlas storage bounded.
3. **`predictions`** *(unique compound index `{ userId: 1, matchId: 1, cycle: 1, innings: 1, over: 1 }`)*
   - `userId`, `name`, `matchId`, `cycle`, `innings`, `over`, `bucket` (`'0-5' | '6-10' | '11+'`), `points` (`0 | 3 | 10`)
   - Scored automatically on the final legal ball of an over or when an innings ends.
4. **`chats`** *(timestamps enabled)*
   - `matchId`, `name`, `text` (max 300 chars, moderated via regex + Groq)
5. **`inningssummaries`** *(unique compound index `{ matchId: 1, cycle: 1, innings: 1 }`)*
   - `matchId`, `cycle`, `innings`, `title`, `highlights` (3 strings), `aiGenerated` (Boolean)

## Key Engineering Flows

### Zero-Gap Reconnect Replay
1. Client opens `/ws?matchId=demo&since=<lastSeq>`.
2. Server attaches `ws.queue = []` **before** querying MongoDB so live deliveries arriving mid-query are buffered instead of dropped.
3. Server replays all persisted balls with `seq > lastSeq` in ascending order, flushes `ws.queue` (deduplicating via `b.seq <= ws.sent`), clears `ws.queue = null`, and sends `{ type: "synced" }`.
4. Client tracks missed deliveries during reconnect and displays a catch-up recap banner.

### Serialized Prediction Lock
Both `bowl()` and `POST /api/matches/:id/predictions` run through the same in-process promise queue (`serial`). This guarantees a prediction cannot slip in concurrently with the first delivery of that over, and the unique MongoDB index guarantees one prediction per fan per over even under duplicate requests.

### AI Grounding & Non-Blocking Guardrails
- **Commentary:** Fired asynchronously after broadcasting the ball so LLM latency never slows the live feed. Prompt passes only `{ batter, bowler, event }`. Any output containing digits is rejected in favor of a deterministic template.
- **Ask the Match:** Regex handles 13 core intents immediately; fallback calls Groq with `temperature: 0` strictly to pick an allowlisted intent token (or `none`). All numeric answers are computed directly in Node from MongoDB `balls`, and unsupported questions are refused.
- **Moderation:** Fast regex check plus Groq classification (`BLOCK` / `ALLOW`, `temperature: 0`) for English, Hindi, and Hinglish; returns HTTP `422` when blocked.
- **Innings Summary:** Only generated when `state.done` becomes `true`, passing exact precomputed innings stats and validating a strict 3-string JSON array (with deterministic fallback).

### Match Pulse (Win Probability & What-If Simulator)
Logistic win probability model (`computePulse`) runs identically on the backend (`GET /api/matches/:id/pulse`) and frontend (0ms interactive What-If scenario buttons: `+6 Six`, `+W Wicket`, `3 Dots`, `Big Ov (+16)`, `Collapse (4/2W)`), using wickets in hand, balls remaining, par/RRR, and 12-ball momentum.

## Key Trade-Offs & Scaling to 100,000 Fans

| Choice | Why chosen | Trade-off / What breaks at 100k fans | Next step at scale |
| --- | --- | --- | --- |
| Single-process `ws` hub + `serial` queue | Simple, zero extra infra, <205ms fan-out for 50 clients | One Node loop, memory, and OS sockets cap concurrent WS connections; multi-instance deploy needs shared pub/sub | Horizontal WS gateways connected via **Redis Pub/Sub** (G1) |
| In-memory rate limits (`Map`s) | Fast, zero external dependencies, auto-pruned | Resets on restart and does not share state across instances | Move rate-limit counters to **Redis** |
| Per-ball MongoDB reads for scorecard/replay | Always strongly consistent | Heavy read load at high fan concurrency | Cache latest match state, scorecard & last 100 balls in **Redis** + CDN |
| Split hosting (Vercel + Render Free) | Free, fast CDN frontend + persistent WS backend | Render free tier sleeps after ~15m idle (30–50s cold start) | Upgrade backend to always-on container + MongoDB M10+ / read replicas |
| JWT in `localStorage` | Simple cross-origin Bearer auth (no CSRF) | More exposed to XSS than `HttpOnly` cookies (mitigated with strict CSP + React escaping) | Migrate to `HttpOnly; Secure; SameSite=None` cookies with CSRF token |
