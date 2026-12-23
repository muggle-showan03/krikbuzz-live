# Krikbuzz Live

A real-time, database-backed cricket match centre built with **React 19 + Vite + Tailwind CSS v4**, **Express 5**, **native WebSockets (`ws`)**, **PostgreSQL (Neon) + Prisma ORM**, and **Google Gemini (`@google/genai`)**.

## Live Deployment
- **Frontend (Vercel):** https://krikbuzz-live-virid.vercel.app
- **Backend API (Render):** https://krikbuzz-live-api-enxk.onrender.com
- **Health Endpoint:** https://krikbuzz-live-api-enxk.onrender.com/api/health

> **Hosting note (Render Free Tier):** Render's free web service spins down after 15 minutes of inactivity, pausing the 3-second simulator until the next HTTP request wakes it up. Avoid running a local backend and Render against the same Neon database simultaneously so only one simulator writes sequence numbers to the `demo` match.

## Test Logins
- **Demo Fan Account:** Sign up with any email in the **Sign In → Create Fan Pass** modal (all self-registered accounts are server-enforced as `role: "fan"`).
- **Seeded Admin Account (`backend/prisma/seed.js`):**
  - Email: `admin@krikbuzz.live`
  - Password: `AdminPass123!`
  - *(Used only to test admin-only `POST /api/matches/:matchId/simulate` — replace with an env var before any real production use.)*

## Feature Status
| Feature | Status | Details |
|---|---|---|
| Live Scoreboard & 3s Simulator | Complete | Transactional `prisma.$transaction`, overs, CRR, extras (`wide`/`no-ball`), innings rollover |
| Native WebSocket (`ws`) & Replay | Complete | 4-stage buffered reconnect (`/ws?matchId=demo&since=N`), `lastSeqRef` + `seenSeqsRef` idempotency |
| Auth & RBAC | Complete | `bcryptjs`, JWT (`7d`), `zod`, server-forced `fan` role, admin-only `/simulate` |
| Over Predictions & Leaderboard | Complete | Buckets (`0-5`, `6-10`, `11+`), backend lock, DB `@@unique` (`409`), auto scoring (`10`/`3`/`0`), live WS broadcast |
| Real-Time Fan Chat | Complete | Rolling `5 / 10s` rate limit (`429`), tiered local + Gemini moderation (`422`), `429` quota cooldown |
| Non-Blocking AI Commentary | Complete | Separate polling worker (`gemini-3.5-flash-lite`), factual `[Fallback]` safety net, quota protection |
| Grounded "Ask the Match" | Complete | Code-first DB calculations (`score`, `wickets`, `crr`, `last 5`), refuses unsupported questions |
| Mobile-First Broadcast UI | Complete | Responsive desktop 12-col layout + 5-tab mobile bottom nav, zero-jitter tabular numerals |
| Automated Tests & Load Test | Complete | Vitest `9/9` local & Render; 50-client WS load test `13 ms` spread / `0` missing locally |
| Public Deployment | Complete | Neon PostgreSQL + Render API + Vercel HTTPS frontend |

## Required API & WebSocket Endpoints
- `GET /api/health`
- `POST /api/auth/signup` · `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:matchId/balls?since=N`
- `POST /api/matches/:matchId/simulate` *(Admin only)*
- `POST /api/matches/:matchId/predictions` *(Auth required)*
- `GET /api/matches/:matchId/leaderboard`
- `GET /api/matches/:matchId/chat` · `POST /api/matches/:matchId/chat` *(Auth + rate limit + moderation)*
- `POST /api/matches/:matchId/ask`
- `WS /ws?matchId=demo&since=N`

## Environment Variables (`.env.example`)
See [`.env.example`](./.env.example) at the repository root for all required placeholder variables (`PORT`, `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `JWT_SECRET`, `GEMINI_API_KEY`).

For the frontend (`frontend/.env`):
```env
VITE_API_URL=http://localhost:5000
VITE_WS_URL=ws://localhost:5000
```
*(Production on Vercel uses `https://` and `wss://` with no trailing slash.)*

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
# Copy root .env.example into backend/.env and fill in real values
npx prisma migrate deploy
node prisma/seed.js
npm run dev
```

### 2. Frontend
```powershell
cd frontend
npm install
# Create frontend/.env with VITE_API_URL and VITE_WS_URL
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

## AI Usage Log
Runtime AI features (`gemini-3.5-flash-lite` commentary, grounded Ask the Match, hybrid moderation) and AI-assisted development notes are documented in [AI_USAGE.md](./AI_USAGE.md).

## Documentation
- [ARCHITECTURE.md](./ARCHITECTURE.md) — system diagram, ER data model, trade-offs, and verified metrics
- [FLOW.md](./FLOW.md) — auth, live ball, WebSocket replay, prediction, chat, and AI flows
- [DECISION.md](./DECISION.md) — key technical decisions and trade-offs
- [AI_USAGE.md](./AI_USAGE.md) — runtime AI architecture and AI-assisted development log
