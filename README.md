# Krikbuzz Live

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

- **Frontend**: React 18 + Vite PWA (`client/`) with Service Worker offline scorecard caching, Web Notifications for wickets, and Web Speech API voice "Ask the Match".
- **Backend**: Node.js + Express + `ws` native WebSockets (`server/`).
- **Database**: MongoDB (`mongoose`), with automatic `mongodb-memory-server` fallback for zero-config local/test runs when `ALLOW_MEMORY_DB_FALLBACK=true`.
- **Scaling**: Redis pub/sub (`ioredis`) across multiple Node.js API instances (`REDIS_URL` + `INSTANCE_ID`), with local `EventEmitter` fallback when `REDIS_URL` is unset.
- **AI**: Multi-provider LLM client (Gemini, Groq, OpenRouter, OpenAI) with strict anti-hallucination guardrails and deterministic grounded fallback when no API key is configured.

## Quick Start

1. **Install dependencies**:
   ```bash
   npm install
   npm --prefix server install
   npm --prefix client install
   ```

2. **Configure environment**:
   Copy `.env.example` to `.env` and customize `MONGODB_URI`, `JWT_SECRET`, and optionally `GEMINI_API_KEY` / `GROQ_API_KEY` / `REDIS_URL`.

3. **Run in development** (starts API on `:4000` and React UI on `:5173`):
   ```bash
   npm run dev
   ```
   Seeded admin credentials (auto-created on boot):
   - Email: `admin@krikbuzz.live`
   - Password: `Admin@123`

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

## Architecture & Walkthrough Notes

1. **How a reconnecting fan gets missed balls without gaps or duplicates**:
   In `server/src/realtime/wsHub.js`, the socket joins the match room immediately (`ready = false`) *before* querying MongoDB (`MatchBalls.getBallsSince(matchId, since)`) for `seq > since`. Any live balls emitted while MongoDB is being queried are buffered in memory on `clientState.buffer`. Once the DB replay completes, the buffer drains any event with `seq > lastSentSeq`, and then `ready = true` switches to direct live delivery.

2. **How we stop the AI from inventing stats**:
   In `server/src/services/aiService.js`, `buildMatchFacts(match, balls)` computes exact totals, batter/bowler aggregates, and overs directly from stored MongoDB `MatchBalls` records. Unanswerable topics (weather, salaries, future winners, external trivia) are blocked upfront by guardrails, and the LLM prompt strictly restricts responses to `MATCH_DATA` JSON with explicit refusal instructions.

3. **What breaks first at 100,000 fans (and how to scale)**:
   - *First bottleneck*: A single Node.js WebSocket process saturates CPU/memory/FD limits (`ulimit` + JSON serialization `100k * payload` per ball) and MongoDB read queries if 100k reconnecting clients hit `Ball.find` simultaneously after a blip.
   - *Mitigation*: Horizontal WebSocket edge nodes behind L4/L7 load balancing using Redis pub/sub (already implemented in `server/src/realtime/pubsub.js`), pre-serialized broadcast buffers (serialize each ball JSON string once per room instead of per socket), Redis sorted-set caching of recent balls (`seq -> JSON`) to absorb reconnect storms off MongoDB, and CDN/edge caching for `GET /api/matches`.
