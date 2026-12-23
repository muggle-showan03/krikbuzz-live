# Architecture — Krikbuzz Live

## Overview
- **Frontend:** React 19 + Vite + Tailwind CSS v4 (`frontend/`) — mobile-first live match centre using native `WebSocket` (`useLiveMatch`) with `lastSeqRef` / `seenSeqsRef` idempotency and auto-reconnect (`?since=<seq>`).
- **Backend:** Express 5 + native `ws` WebSocket server (`backend/`) sharing a single Node `http.Server` on port `5000`.
- **Database:** PostgreSQL (Neon) managed via Prisma ORM v6.19.3 (`User`, `Match`, `Ball`, `Prediction`, `ChatMessage`).
- **AI Layer:** Single Gemini helper (`backend/src/services/aiClient.js`, `@google/genai`, `gemini-3.5-flash-lite`) powering:
  - Decoupled background commentary worker (`commentaryWorker.js`) with factual `[Fallback]` safety net and quota cooldown.
  - Code-first grounded `POST /api/matches/:matchId/ask` (refuses unsupported questions without calling the LLM).
  - Hybrid local regex + Gemini JSON chat moderation (`moderation.js`).

## Data Flow & Guarantees
- **Transactional Scoring:** `simulateNextBall` wraps `ball.create` + `match.update` in `prisma.$transaction(...)`.
- **Lossless Reconnection Replay:** `hub.js` registers connecting clients in `'buffering'` mode → replays missed balls (`seq > since`, ascending) from PostgreSQL → flushes buffered live events skipping `seq <= lastSentSeq` → switches to `'live'`.
- **Composite Constraints:**
  - `Ball`: `@@unique([matchId, seq])` guarantees strictly ordered replay cursors (including extras).
  - `Prediction`: `@@unique([userId, matchId, innings, over])` prevents duplicate predictions at the DB level (`P2002` → `409 Conflict`).

## Verified Test Results (Local, 2026-12-23)

### API Contract Tests (`npm test` — Vitest v5.1.2)
- **Target:** `http://localhost:5000`
- **Result:** `9 passed (9)` in `19.54s`
- Verified health check, signup (`201`/`409`), login (`200`/`401`), RBAC simulate guard (`401`/`403`), live matches/balls, prediction validation/lock/duplicate (`400`/`201`/`409`), leaderboard, chat moderation/rate limit (`422`/`429`), and grounded Ask the Match (`supported: true`/`false`).

### 50-Client WebSocket Load & Reconnection Test (`node tests/loadTest.js`)
- **Target:** `ws://localhost:5000` (10 clients dropped for 7s, then reconnected with `?since=<lastSeq>`)
```text
=== 50-Client WebSocket Load Test Results ===
Connected clients:      50
Full 50-client balls:   6
Avg balls / client:     9.0
Max broadcast latency:  13 ms (target: < 1000 ms)
Missing balls:          0 (target: 0)
Out-of-order balls:     0 (target: 0)
Duplicate balls:        0 (target: 0)
```
