# Krikbuzz Live

> **Live Link:** https://krikbuzz-live-task.onrender.com/  
> **Health Endpoint:** https://krikbuzz-live-task.onrender.com/api/health

A mobile-first, real-time cricket match centre with live WebSocket ball fan-out, reconnect replay, over predictions & leaderboard, AI-moderated fan chat, grounded "Ask the Match" Q&A, non-blocking per-ball AI commentary, and Redis multi-instance pub/sub scaling.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for full ER diagrams, sequence flows, AI guardrails, and 100k-fan scaling notes.

```mermaid
flowchart LR
    UI["React PWA (Live UI, Voice Ask, Offline SW)"] <-->|"REST + WS /ws?since=seq"| API["Node.js + Express + ws"]
    API <-->|"Pub/Sub & Rate Limit"| Redis["Redis (Optional Multi-Instance)"]
    API --> Mongo["MongoDB (Match, MatchBalls, Prediction, Chat, User)"]
    API -.->|"Async Commentary & Grounded Q&A"| AI["Gemini / Groq LLM"]
```

## Stack (100% JavaScript)

- **Frontend**: React 18 + Vite PWA (`client/`) with Light/Dark theme toggle, custom `MatchSelector` dropdown, `Live` / `Scorecard` (collapsible ball-by-ball) / `Overs` (SVG Manhattan chart) views, live `10:00 → 00:00` next-match countdown, `sessionStorage` reload continuity, Service Worker offline scorecard caching, Web Notifications for wickets, and Web Speech API voice "Ask the Match".
- **Backend**: Node.js + Express + `ws` native WebSockets (`server/`).
- **Database**: MongoDB (`mongoose`), with automatic `mongodb-memory-server` fallback for zero-config local/test runs when `ALLOW_MEMORY_DB_FALLBACK=true` and a sliding 2h–3h retention window (`RETENTION_MAX_HOURS=3`, `RETENTION_KEEP_HOURS=2`) that prunes expired history while keeping active matches intact.
- **Simulator**: Always-live `demo` match (`DEMO_OVERS_PER_INNINGS=20`, `DEMO_BALL_INTERVAL_MS=2500`, 10:00 per match) cycling through an 8-team, 28-fixture round-robin schedule (`IND`, `AUS`, `ENG`, `SA`, `NZ`, `PAK`, `SL`, `WI`) when `DEMO_AUTO_LOOP=true`.
- **Scaling**: Redis pub/sub (`ioredis`) across multiple Node.js API instances (`REDIS_URL` + `INSTANCE_ID`), with local `EventEmitter` fallback when `REDIS_URL` is unset.
- **AI**: Multi-provider LLM client (Gemini, Groq, OpenRouter, OpenAI) with strict anti-hallucination guardrails and deterministic grounded fallback when no API key is configured.

## Setup & Quick Start

**Prerequisites:** Node.js 18+ (tested on Node 24) and MongoDB (local or Atlas; falls back to `mongodb-memory-server` when `ALLOW_MEMORY_DB_FALLBACK=true`).

1. **Install dependencies**:
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```

2. **Configure environment ([.env.example](./.env.example))**:
   Copy `.env.example` to `.env` and fill in your values:
   - Required for production: `MONGODB_URI`, `JWT_SECRET`, `ALLOW_MEMORY_DB_FALLBACK=false`
   - Optional AI & scaling: `GEMINI_API_KEY` (or `GROQ_API_KEY` / `OPENAI_API_KEY` / `OPENROUTER_API_KEY`), `REDIS_URL`
   - Simulator & retention: `DEMO_OVERS_PER_INNINGS=20`, `DEMO_BALL_INTERVAL_MS=2500`, `RETENTION_MAX_HOURS=3`, `RETENTION_KEEP_HOURS=2`

3. **Run in development** (starts API on `:4000` and React UI on `:5173`):
   ```bash
   npm run dev
   ```

4. **Run production build**:
   ```bash
   npm run build
   npm start
   ```

5. **Run 2 API instances with Redis pub/sub (optional G1 scaling)**:
   Start two Node processes pointing at the same `MONGODB_URI` and `REDIS_URL`:
   ```bash
   PORT=4000 INSTANCE_ID=api-1 DEMO_SIMULATOR_ENABLED=true REDIS_URL=redis://127.0.0.1:6379 npm start
   PORT=4001 INSTANCE_ID=api-2 DEMO_SIMULATOR_ENABLED=false REDIS_URL=redis://127.0.0.1:6379 npm start
   ```

## Test Logins

| Role | Email | Password | How It's Provisioned |
|---|---|---|---|
| `admin` | `admin@krikbuzz.live` (or `ADMIN_EMAIL`) | `Admin@123` (or `ADMIN_PASSWORD`) | Auto-seeded on server startup (UI has a **Use seeded admin** button) |
| `fan` | `fan@krikbuzz.live` (any email) | `Fan@123` (min 6 chars) | Sign up via UI (**Sign in → Sign up**) or `POST /api/auth/signup` (`role: "fan"` enforced server-side) |

## Running Tests

```bash
npm test            # runs unit, API contract, and 50-client realtime tests
npm run test:unit
npm run test:contract
npm run test:realtime
```

## API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `{ "token", "user" }` (`fan` role enforced server-side)
- `POST /api/auth/login` `{ email, password }` → `{ "token", "user" }`
- `GET /api/matches` → `{ "matches": [...] }` (always includes `demo`)
- `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }` (balls with `seq > since` sorted ascending)
- `WS /ws?matchId=<id>&since=<seq>` → sends `{ "type": "ball", "seq": <int>, ... }`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`; locked once over starts; unique per user/over; `10` pts exact, `3` pts adjacent)
- `GET /api/matches/:id/leaderboard` → `{ "leaderboard": [...] }`
- `POST /api/matches/:id/chat` `{ text }` (5 msgs / 10s rate limit → `429`; AI moderation → `422`)
- `POST /api/matches/:id/ask` `{ question }` → `{ "answer": "...", "refused": boolean }`
- `POST /api/matches/:id/simulate` (admin-only `403` for fans)

## Feature Status

| Requirement | Status | Notes |
|---|---|---|
| M1 Auth & Roles (`fan` / `admin`) | Implemented | JWT Bearer auth; public signup enforces `fan`; admin seeded on boot |
| M2 Sequenced Live Feed & Scorecard | Implemented | Monotonic `seq`, legal-ball overs (`X.Y`), runs, wickets, CRR/RRR |
| M3 Realtime WS Fan-Out & Replay | Implemented | `/ws?matchId=<id>&since=<seq>`; tested with 50 concurrent clients `<1s` |
| M4 Over Predictions & Leaderboard | Implemented | `0-5`, `6-10`, `11+`; over-start locking (`409`); unique per user/over; `10`/`3` pts |
| M5 Fan Chat Moderation & Rate Limit | Implemented | Realtime WS broadcast; 5 msgs / 10s (`429`); abuse moderation (`422`) |
| M6 AI Commentary & Ask the Match | Implemented | Async non-blocking commentary; DB-grounded Q&A + refusal guardrails |
| M7 Mobile UI, A11y & States | Implemented | Mobile-first responsive layout, Light/Dark themes, skeletons, empty/error states, ARIA roles |
| G1 Multi-Instance Redis Pub/Sub | Implemented | `ioredis` pub/sub (`REDIS_URL`) + Redis chat rate limit with local fallback |
| G2 3-Highlight Innings Summary | Implemented | Generated asynchronously on innings end and broadcast via WS |
| Bonus: Wicket Alerts, Offline PWA, Voice Ask | Implemented | Browser/SW notifications, `sw.js` + `localStorage` scorecard, Web Speech API |

## AI Usage Log

- **Where AI Helped:** Used AI coding assistants to scaffold initial Express routes, Mongoose schemas, React components, Mermaid diagrams, and unit/contract/realtime test suites.
- **Where We Checked & Fixed:**
  - Caught and fixed `\b` word-boundary regex bugs in chat moderation (`fucking` bypassed initial pattern) and moved rate-limit recording after `422` moderation so blocked messages don't eat valid user quota.
  - Replaced deprecated `gemini-2.0-flash` with `gemini-flash-lite-latest` + model fallback after live API `404`/`503` checks.
  - Consolidated `balls` into per-edition `MatchBalls` documents and fixed index upgrades + `2h–3h` retention timestamp alignment.
- **Where AI Was Intentionally Not Used:** Scorecard math (`legalBalls`, overs, run rate), WebSocket sequencing/replay (`wsHub.js`), prediction over-locking & `10`/`3` scoring, rate limiting, and `buildMatchFacts()` aggregations are 100% deterministic server code—and runtime LLM commentary/Q&A never blocks the live feed or invents unstored stats.

## Architecture & Walkthrough Notes

1. **How a reconnecting fan gets missed balls without gaps or duplicates**:
   In `server/src/realtime/wsHub.js`, the socket joins the match room immediately (`ready = false`) *before* querying MongoDB (`MatchBalls.getBallsSince(matchId, since)`) for `seq > since`. Any live balls emitted while MongoDB is being queried are buffered in memory on `clientState.buffer`. Once the DB replay completes, the buffer drains any event with `seq > lastSentSeq`, and then `ready = true` switches to direct live delivery.

2. **How we stop the AI from inventing stats**:
   In `server/src/services/aiService.js`, `buildMatchFacts(match, balls)` computes exact totals, batter/bowler aggregates, and overs directly from stored MongoDB `MatchBalls` records. Unanswerable topics (weather, salaries, future winners, external trivia) are blocked upfront by guardrails, and the LLM prompt strictly restricts responses to `MATCH_DATA` JSON with explicit refusal instructions.

3. **What breaks first at 100,000 fans (and how to scale)**:
   - *First bottleneck*: A single Node.js WebSocket process saturates CPU/memory/FD limits (`ulimit` + JSON serialization `100k * payload` per ball) and MongoDB read queries if 100k reconnecting clients hit `MatchBalls` simultaneously after a blip.
   - *Mitigation*: Horizontal WebSocket edge nodes behind L4/L7 load balancing using Redis pub/sub (already implemented in `server/src/realtime/pubsub.js`), pre-serialized broadcast buffers (serialize each ball JSON string once per room instead of per socket), Redis sorted-set caching of recent balls (`seq -> JSON`) to absorb reconnect storms off MongoDB, and CDN/edge caching for `GET /api/matches`.
