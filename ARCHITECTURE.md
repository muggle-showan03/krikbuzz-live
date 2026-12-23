# Architecture — Krikbuzz Live

## System Diagram

```mermaid
flowchart LR
  subgraph Client["Frontend (Vercel)"]
    UI["React 19 + Vite + Tailwind v4"]
    Hook["useLiveMatch (lastSeqRef / seenSeqsRef)"]
    UI --> Hook
  end

  subgraph Server["Backend (Render — Shared Node HTTP Server)"]
    Express["Express 5 REST API (/api/*)"]
    WS["Native WebSocket Hub (/ws)"]
    Sim["3s Match Simulator (matchSimulator.js)"]
    Worker["Non-Blocking Commentary Worker"]
    AI["Gemini Client (gemini-3.5-flash-lite)"]

    Sim -->|"commit -> broadcast"| WS
    Worker -->|"type: commentary"| WS
    Express -->|"type: chat"| WS
    Worker --> AI
    Express -->|"Ask / Moderation"| AI
  end

  subgraph DB["Database (Neon PostgreSQL)"]
    PG[("PostgreSQL + Prisma v6.19.3")]
  end

  UI -->|"HTTPS REST + Bearer JWT"| Express
  Hook <-->|"WSS (?matchId=demo&since=N)"| WS
  Express --> PG
  WS -->|"Replay (seq > since)"| PG
  Sim -->|"prisma.$transaction"| PG
  Worker --> PG
```

## Components
- **Frontend (`frontend/`):** React 19 + Vite + Tailwind CSS v4, mobile-first broadcast match centre. Connects over native `WebSocket`, tracks `lastSeqRef` + `seenSeqsRef` for idempotency, and auto-reconnects with `?since=<lastSeq>`.
- **Backend (`backend/`):** Express 5 + native `ws` sharing one Node `http.createServer(app)` instance.
  - `src/simulator/scoring.js`: Pure cricket math (`formatOvers`, `calculateCRR`, `generateRandomDelivery`).
  - `src/simulator/matchSimulator.js`: Transactional 3-second simulator with `isTickRunning` guard, innings rollover (10 wickets or 120 legal balls), and automatic over scoring hook.
  - `src/websocket/hub.js`: 4-stage buffered reconnection hub (`buffering` → DB replay → deduplicated flush → `live`).
  - `src/services/predictions.js`: Bucket scoring (`10` exact / `3` adjacent), current-innings tail aggregation, and top-20 leaderboard.
  - `src/services/aiClient.js`: Single `@google/genai` helper (`gemini-3.5-flash-lite`) with lazy env initialization, JSON mode, and `429` retry-delay parsing.
  - `src/services/commentaryWorker.js`: Decoupled polling worker (`take: 1`), skips stale backlog (> 60s), writes factual `[Fallback]` on failure/cooldown.
  - `src/services/moderation.js`: Local regex/obfuscation filter + Gemini JSON classification.
  - `src/middleware/auth.js` & `src/middleware/rateLimit.js`: JWT verification, `requireAdmin`, and rolling `5 / 10s` per-user chat limiter.
- **Database (`backend/prisma/schema.prisma`):** PostgreSQL on Neon with Prisma ORM v6.19.3 (`url` pooled + `directUrl` unpooled for migrations).

## Data Model

```mermaid
erDiagram
  User ||--o{ Prediction : submits
  User ||--o{ ChatMessage : sends
  Match ||--o{ Ball : has
  Match ||--o{ Prediction : tracks
  Match ||--o{ ChatMessage : contains

  User {
    string id PK
    string name
    string email UK
    string passwordHash
    string role
    datetime createdAt
  }

  Match {
    string id PK
    string title
    string battingTeam
    string bowlingTeam
    int runs
    int wickets
    int legalBalls
    int currentInnings
    string status
    datetime createdAt
  }

  Ball {
    string id PK
    string matchId FK
    int seq
    int innings
    int runs
    boolean wicket
    boolean legal
    string extraType
    string commentary
    string commentaryStatus
    datetime createdAt
  }

  Prediction {
    string id PK
    string userId FK
    string matchId FK
    int innings
    int over
    string bucket
    int pointsAwarded
    boolean scored
    datetime createdAt
  }

  ChatMessage {
    string id PK
    string userId FK
    string matchId FK
    string text
    datetime createdAt
  }
```

### Critical Database Constraints
- `Ball`: `@@unique([matchId, seq])` guarantees strictly unique, monotonic replay cursors (including extras like wides/no-balls that do not increment `legalBalls`).
- `Prediction`: `@@unique([userId, matchId, innings, over])` prevents duplicate predictions per user per over even under simultaneous double-click requests (Prisma `P2002` → `409 Conflict`).

## Key Trade-offs
| Decision | Trade-off | Rationale |
|---|---|---|
| **Render Free Tier** | Spins down after 15 min idle, pausing the 3s simulator until woken | Zero hosting cost for demo; production would run the simulator on an always-on worker |
| **Single-writer simulator** | Running local + Render against the same Neon DB simultaneously creates `seq` gaps in each hub's live stream | Avoids Redis pub/sub complexity at hackathon scale; production multi-instance setup would use Redis pub/sub or LISTEN/NOTIFY |
| **In-memory WS hub & rate limiter** | Connections and rolling-window timestamps reset on server restart and are per-instance | Fast, zero extra infrastructure; production multi-node scaling would move rate limits to Redis |
| **Hybrid AI moderation (`429` cooldown)** | During Gemini daily quota exhaustion (`500/day`), chat falls back to a strict local regex/obfuscation filter rather than returning `503` for hours | Keeps live chat usable while still blocking abusive language (`422`); unexpected non-quota errors still fail closed (`503`) |
| **`commentaryWorker` skips stale balls (> 60s)** | Historical backlog gets `[Fallback]` rather than LLM commentary | Preserves daily Gemini free-tier quota for fresh live deliveries, chat moderation, and Ask the Match |
| **`GET /balls?since=0` on initial load** | Returns all match balls before client slices the latest 30 (~4s on Render after thousands of demo balls) | Keeps the API contract simple and faithful (`since=N`); adding an optional `limit` param or archiving old demo cycles would optimize initial load further |
| **Native `ws` over Socket.IO** | Slightly more manual buffering/reconnect code | Zero proprietary framing, lighter overhead, native browser `WebSocket`, satisfies competition requirement |

## Verified Test Results (2026-12-23)

### API Contract Tests (`npm test` — Vitest v5.1.2)
- **Local (`http://localhost:5000`):** `9 passed (9)` in `19.54s`
- **Live Render (`https://krikbuzz-live-api-enxk.onrender.com`):** `9 passed (9)` in `30.04s`

### 50-Client WebSocket Load & Reconnection Test (`node tests/loadTest.js`)
**Local (`ws://localhost:5000`, 10 clients dropped for 7s then reconnected with `?since=<lastSeq>`):**
```text
Connected clients:      50
Full 50-client balls:   6
Avg balls / client:     9.0
Max broadcast latency:  13 ms (target: < 1000 ms)
Missing balls:          0 (target: 0)
Out-of-order balls:     0 (target: 0)
Duplicate balls:        0 (target: 0)
```
