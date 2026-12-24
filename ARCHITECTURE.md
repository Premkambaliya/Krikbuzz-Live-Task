# Krikbuzz Live — System Architecture

See [README.md](./README.md) for quick-start commands, environment configuration, and the HTTP/WebSocket contract.

## High-Level Topology

```mermaid
flowchart LR
    Client["React PWA Client\n(Mobile-First + SW + WS)"]
    LB["Nginx / Load Balancer\n(/api + /ws)"]
    API1["Node.js + Express + ws\nInstance 1 (Simulator)"]
    API2["Node.js + Express + ws\nInstance 2"]
    Redis["Redis Pub/Sub & Rate Limit\n(Optional, local fallback)"]
    Mongo["MongoDB\n(Match, MatchBalls, Prediction, ChatMessage, User)"]
    LLM["Gemini / Groq / OpenAI\n(Non-blocking + Guardrails)"]

    Client <-->|HTTPS + WSS| LB
    LB <--> API1
    LB <--> API2
    API1 <--> Redis
    API2 <--> Redis
    API1 --> Mongo
    API2 --> Mongo
    API1 -.->|Async Commentary, Ask, Mod| LLM
    API2 -.->|Ask, Mod| LLM
```

## Module Layout

- **Backend (`server/src/`)**
  - `index.js` & `app.js`: Boots MongoDB (`config/db.js`), Redis/local pub-sub (`realtime/pubsub.js`), admin seed + `demo` match (`services/matchEngine.js`), HTTP routes, WebSocket server (`realtime/wsHub.js`), and serves `client/dist` in production.
  - `middleware/auth.js` & `routes/auth.js`: JWT Bearer authentication (`requireAuth`, `optionalAuth`, `requireAdmin`) with `bcryptjs` password hashing. Public `/api/auth/signup` enforces `role: 'fan'`.
  - `models/`:
    - `User.js`: `email` (unique), `passwordHash`, `name`, `role` (`'fan' | 'admin'`).
    - `Match.js`: Match metadata, `oversPerInnings`, `edition`, monotonic `nextSeq`, `currentInnings`, `target`, `result`, `simulatorRunning`, `archiveOf`, and per-innings batter/bowler/summary snapshots.
    - `MatchBalls.js`: One document per `(matchId, edition)` (`collection: 'matchballs'`), holding aggregated `summary.runsBreakdown` (`dot`, `one`, `two`, `three`, `four`, `six`, `extra`, `wicket`) and an ordered `balls` array (capped via `$slice: -500`).
    - `Prediction.js`: Unique compound index `{ matchId: 1, edition: 1, userId: 1, innings: 1, over: 1 }` preventing duplicate predictions per fan per over.
    - `ChatMessage.js`: Per-match persisted chat messages indexed by `{ matchId: 1, createdAt: -1 }`.
  - `services/matchEngine.js` & `services/scorecard.js`: Per-match async lock (`withMatchLock`) serializing deliveries, legal-ball overs (`X.Y`), strike/bowler rotation, over-end prediction scoring, match archiving (`<matchId>-ed-<edition>`), and non-blocking async commentary/innings summary dispatch.
  - `services/simulator.js`: Drives the `demo` match (`DEMO_BALL_INTERVAL_MS`, default `2500ms`), auto-archiving and looping when `DEMO_AUTO_LOOP=true`.
  - `services/aiService.js`: Chat moderation (`moderateChatMessage`), per-ball commentary (`generateBallCommentary`), grounded Q&A (`answerMatchQuestion`), and 3-highlight innings summaries (`generateInningsSummary`).

- **Frontend (`client/src/`)**
  - `App.jsx`: Coordinates REST bootstrap, offline `localStorage` snapshot fallback, WebSocket event handling, and browser/Service Worker wicket alerts.
  - `hooks/useMatchSocket.js`: Connects `/ws?matchId=<id>&since=<seq>` with exponential-backoff reconnects tracking `lastSeqRef`.
  - `components/`: `Scoreboard.jsx`, `OverChart.jsx`, `BallFeed.jsx`, `PredictionsPanel.jsx`, `FanChat.jsx`, `AskMatch.jsx` (with Web Speech API voice input), `AdminControls.jsx`, `AuthModal.jsx`.
  - `public/sw.js` & `public/manifest.webmanifest`: Offline shell/asset caching and notification click handling.

## Key Engineering Flows

### 1. Race-Free Reconnect Replay (`/ws?matchId=<id>&since=<seq>`)

```mermaid
sequenceDiagram
    participant C as Reconnecting Client (since=10)
    participant H as WsHub (server/src/realtime/wsHub.js)
    participant DB as MongoDB (MatchBalls)

    C->>H: Connect /ws?matchId=demo&since=10
    H->>H: Register clientState (ready=false, lastSentSeq=10, buffer=[])
    H-->>C: {"type":"connected","since":10}
    H->>DB: MatchBalls.getBallsSince("demo", 10)
    Note over H: Live ball seq=13 arrives during DB query -> pushed to clientState.buffer
    DB-->>H: Balls seq 11, 12
    H-->>C: Send seq 11, 12 (update lastSentSeq=12)
    H->>H: Drain buffer where seq > lastSentSeq
    H-->>C: Send seq 13 (update lastSentSeq=13)
    H->>H: Set ready=true (direct live delivery)
```

Registering the socket in the match room *before* awaiting MongoDB guarantees zero missed deliveries between the DB snapshot and live stream, while `lastSentSeq` prevents duplicate frames.

### 2. Non-Blocking AI Commentary & Anti-Hallucination Guardrails

- **Commentary (M6a):** `recordBall()` persists the delivery and broadcasts `{ type: "ball", ... }` immediately. Commentary generation is scheduled via `setImmediate` (`generateAndBroadcastCommentaryAsync`) strictly from the single delivery JSON payload, then updates `MatchBalls` and emits `{ type: "commentary", seq, commentary }`.
- **Ask the Match (M6b):** `buildMatchFacts(match, balls)` aggregates batters, bowlers, overs, boundaries, and extras directly from stored `MatchBalls` records for that match edition. Out-of-scope topics (weather, salaries, toss, future winners, external trivia) are blocked upfront by `UNANSWERABLE_TOPIC_RE`, and the LLM prompt restricts answers strictly to `MATCH_DATA` JSON with explicit refusal instructions. A deterministic grounded engine handles fallback if an external LLM is unavailable.

### 3. Prediction Locking & Scoring (M4) & Chat Controls (M5)

- **Predictions:** `POST /api/matches/:id/predictions` checks `MatchBalls.hasOverStarted(matchId, edition, innings, over)` and rejects started/finished overs with HTTP `409`. The unique MongoDB index enforces one prediction per fan per over (`409` on duplicate). When the 6th legal ball of an over completes, `scoreOverPredictions()` awards `10` pts (exact bucket) or `3` pts (adjacent bucket).
- **Fan Chat:** `checkChatRateLimit()` enforces a sliding window of 5 messages per 10 seconds (`429`) using Redis sorted sets when `REDIS_URL` is configured (or an in-memory timestamp array locally), without letting `422` moderation rejections consume valid message quota.

### 4. Scaling & 100,000-Fan Bottleneck Analysis (G1)

- **Multi-instance WebSocket scaling:** `realtime/pubsub.js` uses Redis `ioredis` pub/sub (`krikbuzz:match:<id>`) so any instance receiving a delivery fans it out to sockets connected across all instances (`docker-compose.yml` + `deploy/nginx.conf`).
- **What breaks first at 100,000 concurrent fans:**
  1. Single-process event-loop CPU & socket file-descriptor saturation from `100,000` per-socket `JSON.stringify` calls per ball (`~33k+` frames/sec during bursts).
  2. Reconnect stampedes hitting MongoDB `MatchBalls` simultaneously after a network blip.
- **Scale-out mitigations:**
  - Horizontally shard WebSocket gateway processes behind L4/L7 load balancing via Redis pub/sub.
  - Serialize each ball event string **once per room** rather than per client.
  - Cache recent balls in a Redis sorted set (`seq -> JSON`) to absorb reconnect replays without touching MongoDB, and put `GET /api/matches` behind short-TTL edge caching.
