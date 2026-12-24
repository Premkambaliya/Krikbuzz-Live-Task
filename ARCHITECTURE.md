# Krikbuzz Live — System Architecture

See [README.md](./README.md) for quick-start commands, environment configuration, and the HTTP/WebSocket contract.

## 1. High-Level Topology

```mermaid
flowchart LR
    Client["React PWA Client (Mobile + Offline SW + WS)"]
    API1["Node.js + Express + ws (Instance 1 / Simulator)"]
    API2["Node.js + Express + ws (Instance 2)"]
    Redis["Redis Pub/Sub and Chat Rate Limiter"]
    Mongo["MongoDB (Match, MatchBalls, Prediction, ChatMessage, User)"]
    LLM["Gemini / Groq / OpenAI (Commentary, Ask, Moderation)"]

    Client <-->|"HTTPS + WSS"| API1
    Client <-->|"HTTPS + WSS"| API2
    API1 <-->|"krikbuzz:match:*"| Redis
    API2 <-->|"krikbuzz:match:*"| Redis
    API1 --> Mongo
    API2 --> Mongo
    API1 -.->|"Non-blocking AI"| LLM
    API2 -.->|"Ask & Moderation"| LLM
```

## 2. MongoDB Data Model

```mermaid
erDiagram
    USER ||--o{ PREDICTION : places
    USER ||--o{ CHATMESSAGE : sends
    MATCH ||--o{ MATCHBALLS : stores_by_edition
    MATCH ||--o{ PREDICTION : tracks
    MATCH ||--o{ CHATMESSAGE : hosts

    USER {
        ObjectId _id
        string email
        string name
        string role
    }
    MATCH {
        string _id
        string title
        int edition
        int nextSeq
        int currentInnings
        string status
        int target
    }
    MATCHBALLS {
        string matchId
        int edition
        string status
        int latestSeq
        object summary
        array balls
    }
    PREDICTION {
        string matchId
        int edition
        ObjectId userId
        int innings
        int over
        string bucket
        int pointsAwarded
    }
    CHATMESSAGE {
        string matchId
        ObjectId userId
        string userName
        string text
    }
```

- **`MatchBalls` (`server/src/models/MatchBalls.js`)**: Stores one document per `(matchId, edition)` with `summary.runsBreakdown` (`dot`, `one`, `two`, `three`, `four`, `six`, `extra`, `wicket`) and an ordered `balls` array (capped via `$slice: -500`), preserving completed editions alongside active matches.
- **`Prediction` (`server/src/models/Prediction.js`)**: Enforces one prediction per fan per over via unique compound index `{ matchId: 1, edition: 1, userId: 1, innings: 1, over: 1 }`.
- **`Retention` (`server/src/services/retention.js`)**: Runs a sliding `2h–3h` cleanup window (`RETENTION_MAX_HOURS=3`, `RETENTION_KEEP_HOURS=2`) so once archived history reaches 3 hours old, completed records older than 2 hours are pruned while preserving active live matches.
- **`Tournament Schedule` (`server/src/services/teams.js`)**: Cycles the `demo` match through 28 unique pairings across 8 international teams (`IND`, `AUS`, `ENG`, `SA`, `NZ`, `PAK`, `SL`, `WI`) with `10:00` (`20` overs at `2.5s`/ball) per match.

## 3. Ball Delivery & Non-Blocking AI Pipeline

```mermaid
flowchart TD
    Trigger["Simulator Tick or Admin /simulate"] --> Lock["withMatchLock per matchId"]
    Lock --> Update["Update Innings, Batters, Bowlers, Over & Increment seq"]
    Update --> Persist["Save Match and Append to MatchBalls"]
    Persist --> Fanout["Broadcast type:ball via Pub/Sub & WebSocket (< 1s)"]
    Persist --> AsyncComm["setImmediate: Generate 1-line AI Commentary"]
    AsyncComm --> SaveComm["Update MatchBalls.balls.$.commentary & Emit type:commentary"]
    Persist --> OverEnd{"Over Completed?"}
    OverEnd -->|Yes| ScorePred["Score Predictions (10 exact / 3 adjacent) & Emit prediction_scored"]
    Persist --> InnEnd{"Innings Ended?"}
    InnEnd -->|Yes| AsyncSum["setImmediate: Generate 3-Highlight Innings Summary & Emit innings_summary"]
```

## 4. Race-Free Reconnect Replay (`/ws?matchId=<id>&since=<seq>`)

```mermaid
sequenceDiagram
    participant C as Reconnecting Client (since=10)
    participant H as WsHub (server/src/realtime/wsHub.js)
    participant DB as MongoDB (MatchBalls)

    C->>H: Connect /ws?matchId=demo&since=10
    H->>H: Register clientState (ready=false, lastSentSeq=10, buffer=[])
    H-->>C: {"type":"connected","since":10}
    H->>DB: MatchBalls.getBallsSince("demo", 10)
    Note over H: Live ball seq=13 arrives during DB query -> queued in clientState.buffer
    DB-->>H: Balls seq 11, 12
    H-->>C: Send seq 11, 12 (lastSentSeq=12)
    H->>H: Drain buffer where seq > lastSentSeq
    H-->>C: Send seq 13 (lastSentSeq=13)
    H->>H: Set ready=true (direct live delivery)
```

Registering the socket in the match room *before* awaiting MongoDB guarantees zero missed deliveries between the DB query and live stream, while `lastSentSeq` prevents duplicate frames.

## 5. AI Grounding & Anti-Hallucination Flow

```mermaid
flowchart LR
    Q["User Question"] --> Guard{"Out-of-Scope Topic Check?"}
    Guard -->|"Weather, Salary, Toss, Future"| Refuse["Return Guardrail Refusal (refused: true)"]
    Guard -->|"Match Stat Question"| Facts["buildMatchFacts() from MatchBalls"]
    Facts --> LLM["Gemini / Groq with Strict MATCH_DATA JSON Prompt"]
    LLM -->|"Success"| Ans["Grounded Answer (provider: llm)"]
    LLM -->|"Unavailable / Timeout"| Det["Deterministic Stat Resolver (provider: grounded-engine)"]
```

- **Ask the Match (`server/src/services/aiService.js`)**: `buildMatchFacts(match, balls)` computes exact batter, bowler, over, boundary, and extra totals directly from MongoDB `MatchBalls` records. Both the guardrail filter and system prompt block unverified numbers and external trivia.
- **Fan Chat (`server/src/routes/matches.js`)**: Enforces a sliding-window rate limit of 5 messages per 10 seconds (`429`) without counting `422` AI-moderation blocks against valid message quota.

## 6. Scaling & 100,000-Fan Bottleneck Analysis

```mermaid
flowchart LR
    Fans["100,000 Concurrent Fans"] --> EdgeLB["L4 / L7 Load Balancer"]
    EdgeLB --> GW1["WS Edge Node 1 (Serialized Once / Room)"]
    EdgeLB --> GW2["WS Edge Node 2 (Serialized Once / Room)"]
    EdgeLB --> GWn["WS Edge Node N"]
    Sim["Match Engine Writer"] --> RedisBus["Redis Pub/Sub + Sorted-Set Replay Cache"]
    RedisBus --> GW1
    RedisBus --> GW2
    RedisBus --> GWn
    Sim --> MongoPrimary["MongoDB Primary"]
```

- **Multi-instance WebSocket scaling (`server/src/realtime/pubsub.js`)**: Uses Redis `ioredis` pub/sub (`krikbuzz:match:<id>`) so any instance receiving a delivery fans it out across all instances (`PORT=4000`/`4001` with shared `REDIS_URL`).
- **What breaks first at 100,000 concurrent fans:**
  1. Single-process event-loop CPU & file-descriptor limits from `100,000` per-socket `JSON.stringify` calls per delivery.
  2. Reconnect stampedes hitting MongoDB `MatchBalls` simultaneously after a network blip.
- **Scale-out mitigations:**
  - Horizontally shard WebSocket gateway processes behind L4/L7 load balancing via Redis pub/sub.
  - Serialize each ball payload string **once per room** rather than per client.
  - Cache recent balls in a Redis sorted set (`seq -> JSON`) to absorb reconnect replays off MongoDB, and add short-TTL edge caching for `GET /api/matches`.

## 7. Key Architecture Trade-offs

| Decision | Chosen Approach | Alternative Considered | Why Chosen / Trade-off |
|---|---|---|---|
| Realtime Transport | Native `ws` at `/ws?matchId=...&since=...` | Socket.IO | Matches the raw WebSocket test contract directly with lower framing overhead; requires implementing room & reconnect logic explicitly in `wsHub.js`. |
| Ball Persistence | One `MatchBalls` doc per `(matchId, edition)` (`$slice: -500`) | Unbounded per-ball `balls` collection | Keeps all deliveries and `runsBreakdown` of a match in one readable document and preserves completed editions separately; assumes <= 500 balls per match edition (well above T20). |
| Scaling & Local Dev | Redis pub/sub (`ioredis`) with `EventEmitter` fallback | Mandatory Redis / Kafka | Zero-config local & test startup when `REDIS_URL` is unset while supporting multi-instance fan-out when `REDIS_URL` is provided. |
| AI Reliability | Non-blocking `setImmediate` commentary + strict `MATCH_DATA` JSON & deterministic fallback | Blocking synchronous LLM call per ball | Ensures `< 1s` ball fan-out and prevents hallucinated numbers even under LLM latency spikes or missing keys. |
