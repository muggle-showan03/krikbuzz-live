# Krikbuzz Live

A real-time, database-backed cricket match centre built with **React + Vite + Tailwind CSS v4**, **Express 5**, **native WebSockets (`ws`)**, **PostgreSQL (Neon) + Prisma ORM**, and **Google Gemini (`@google/genai`)**.

## Live Deployment
- **Backend API (Render):** https://krikbuzz-live-api-enxk.onrender.com
- **Health Endpoint:** https://krikbuzz-live-api-enxk.onrender.com/api/health
- **Frontend (Vercel):** Set `VITE_API_URL` and `VITE_WS_URL` (`wss://`) to the Render URL above without trailing slashes, then deploy `frontend/`.

> **Hosting note (Render Free Tier):** Render's free web service spins down after 15 minutes of inactivity, pausing the 3-second simulator until the next HTTP request wakes it up. In production, the simulator would run on an always-on instance. Avoid running a local backend and Render against the same Neon database simultaneously so only one simulator writes sequence numbers to the `demo` match.

## Features
- **Live Scoreboard & Ball-by-Ball Feed:** Transactional 3-second cricket simulator (`prisma.$transaction`) with overs, CRR, extras (`wide`/`no-ball`), wicket handling, and always-live innings rollover.
- **Native WebSocket Replay (`/ws?matchId=demo&since=N`):** 4-stage reconnect hub (`buffering` → PostgreSQL replay → deduplicated buffer flush → `live`) backed by `@@unique([matchId, seq])` and frontend `lastSeqRef`/`seenSeqsRef` idempotency.
- **Auth & RBAC:** `bcryptjs` password hashing, JWT (`7d`), `zod` validation, server-forced `fan` role on signup, admin-only `/api/matches/:matchId/simulate`, and idempotent admin/match seeding.
- **Over Predictions & Live Leaderboard:** Bucket predictions (`0-5`, `6-10`, `11+`), server-side locking once an over starts, DB-enforced uniqueness (`@@unique([userId, matchId, innings, over])` → `409 Conflict`), automatic scoring (`10` exact / `3` adjacent), and live WebSocket leaderboard broadcasts.
- **Real-Time Fan Chat:** Authenticated chat with rolling 5-messages-per-10s rate limit (`429`) and tiered moderation (local regex/obfuscation filter + Gemini JSON moderation with `429` cooldown fallback so chat remains available).
- **Non-Blocking AI Commentary & Grounded Match Desk:** Background commentary worker (`gemini-3.5-flash-lite`) decoupled from the 3-second simulator with `[Fallback]` safety net, plus code-first `POST /api/matches/:matchId/ask` that refuses unsupported questions without calling the LLM.

## Verified Test Results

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

**Note on live Render `wss://` run:** Broadcast spread latency measured `26 ms`, `0` out-of-order, and `0` duplicates across 50 connected clients (`5` full 50-client balls). That run reported artificial sequence gaps because the local backend was still writing to the same Neon database concurrently; re-run `node tests/loadTest.js` with `WS_URL=wss://krikbuzz-live-api-enxk.onrender.com` after stopping the local server to measure clean single-writer replay.

## Local Setup

### 1. Backend
```powershell
cd backend
npm install
# Create backend/.env using root .env.example:
# PORT, DATABASE_URL, DATABASE_URL_UNPOOLED, JWT_SECRET, GEMINI_API_KEY
npx prisma migrate deploy
node prisma/seed.js
npm run dev
```

### 2. Frontend
```powershell
cd frontend
npm install
# Create frontend/.env:
# VITE_API_URL=http://localhost:5000
# VITE_WS_URL=ws://localhost:5000
npm run dev
```

### 3. Tests
```powershell
cd backend
npm test
node tests/loadTest.js
```

For production targets:
```powershell
$env:API_URL="https://krikbuzz-live-api-enxk.onrender.com"
npm test

$env:WS_URL="wss://krikbuzz-live-api-enxk.onrender.com"
node tests/loadTest.js
```

## Documentation
- [ARCHITECTURE.md](./ARCHITECTURE.md) — system design and verified test metrics
- [FLOW.md](./FLOW.md) — auth, live ball, WebSocket replay, prediction, chat, and AI flows
- [DECISION.md](./DECISION.md) — key technical decisions and trade-offs
