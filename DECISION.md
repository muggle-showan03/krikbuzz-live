# Decisions Log

## Database: PostgreSQL (Neon) + Prisma ORM
- **Choice:** PostgreSQL hosted on Neon, accessed via Prisma (`@prisma/client` / `prisma` v6.19.3).
- **Why:**
  - Persistent, managed PostgreSQL with zero local installation overhead.
  - Strong relational integrity, migrations, and type-safe queries via Prisma.
  - Pinned to Prisma v6.19.3 so `schema.prisma` (`url = env("DATABASE_URL")`, `prisma-client-js`) matches the project setup cleanly without mismatched v7/v8 breaking changes.
- **Key Schema Constraints:**
  - `@@unique([matchId, seq])` on `Ball`: Guarantees every delivery in a match has a strictly unique sequence number so WebSocket reconnection replay (`since=<seq>`) never misses or duplicates a ball.
  - `@@unique([userId, matchId, innings, over])` on `Prediction`: Enforces one prediction per user per over at the database level, preventing race-condition duplicates (e.g., double-clicks or simultaneous requests).

## Authentication & Authorization: `bcryptjs` + JWT + Server-Enforced Roles
- **Choice:** `bcryptjs` (cost factor 10) for password hashing, signed JWTs (`jsonwebtoken`, 7-day expiry) for stateless authentication, and `zod` for request validation.
- **Why:**
  - `bcryptjs` is pure JavaScript, avoiding native C++ build tool errors on Windows while providing salted adaptive password hashing.
  - Stateless JWTs work cleanly across REST routes and future WebSocket handshakes without extra session-store lookups.
  - `zod` validates and normalizes incoming payloads before hitting the database.
- **Security Controls:**
  - `role` is never accepted from signup request bodies—it is always forced to `"fan"` server-side; admins are seeded via `prisma/seed.js`.
  - `passwordHash` is strictly excluded from all API responses via Prisma `select` / explicit DTO mapping.
  - `requireAuth` enforces valid Bearer tokens (`401`) and `requireAdmin` enforces `role === 'admin'` (`403`) strictly on the backend.
  - Generic error message (`Invalid email or password`) prevents account enumeration on login.

## Simulator Persistence: Prisma Transaction & Separate `seq` vs. `legalBalls`
- **Choice:** Wrap every delivery write (`ball.create` + `match.update`) inside `prisma.$transaction(...)`, and keep `Ball.seq` separate from `Match.legalBalls`.
- **Why:**
  - **Transactional consistency:** Creating the `Ball` row and updating `Match` totals either both commit or both roll back, so the scoreboard can never drift from ball-by-ball history.
  - **`seq` vs. `legalBalls`:** Extras (`wide`, `no-ball`) do not count toward overs (`legalBalls`) in cricket, yet every delivery still needs a strictly increasing unique `seq` (backed by `@@unique([matchId, seq])`) so WebSocket reconnection replay (`?since=<seq>`) never misses or duplicates an extra.
  - **Always-live rollover:** Resetting `runs`, `wickets`, and `legalBalls` at 10 wickets or 120 legal balls while keeping `seq` monotonically increasing keeps the demo match continuously live without breaking replay cursors.
  - **Pure scoring module (`scoring.js`):** Separating `formatOvers`, `calculateCRR`, and `generateRandomDelivery` from database code keeps the domain math simple to reason about and unit-test.

## Realtime Transport: Native `ws` with Buffered Reconnection Replay
- **Choice:** Native WebSockets (`ws`) attached to the same Node `http.createServer(app)` instance on `/ws`, with a 4-stage buffered replay state machine (`buffering` → `DB replay` → `buffer flush` → `live`).
- **Why:**
  - **Over HTTP polling:** True bidirectional push delivers each ball immediately after transaction commit without wasted empty requests every second.
  - **Over Socket.IO:** Lighter protocol/overhead, zero proprietary framing, easy browser native `new WebSocket(...)` consumption, and satisfies the competition requirement for native WebSockets.
  - **Lossless reconnection:** Starting every connection in `'buffering'` mode before querying PostgreSQL solves the mid-query race condition—no ball committed during replay is lost, and comparing `seq <= client.lastSentSeq` guarantees zero duplicates and strict ascending order.
  - **Shared HTTP port:** Wrapping Express with `http.createServer(app)` lets both REST (`/api/*`) and WebSocket (`/ws`) share port `5000` cleanly for local development and deployment.

## Prediction Duplicate Prevention & Locking: PostgreSQL `@@unique` (`P2002`)
- **Choice:** Enforce one prediction per user per over using a PostgreSQL composite unique constraint (`@@unique([userId, matchId, innings, over])`) and catch Prisma error `P2002` to return `409 Conflict`, paired with server-side over-locking checks against `Match.legalBalls`.
- **Why:**
  - **Race-condition proof:** An in-memory check or `findUnique` before `create` fails when a user double-clicks or sends two simultaneous requests—both pass the read before either inserts. The database constraint makes duplicates physically impossible even across multiple server instances.
  - **Restart safe:** In-memory locks/sets vanish on server restart; PostgreSQL persists both submitted predictions and scored points durably.
  - **Backend-enforced locking:** Checking `match.legalBalls > (over - 1) * 6` on the server prevents clients from spoofing late submissions for already-started overs.
  - **Current-innings scoping:** `getRunsInOver` reads the contiguous tail of deliveries for the target innings so repeated `demo` match rollovers (`1 -> 2 -> 1`) never mix runs from an earlier innings cycle.

## Fan Chat: Rolling-Window Rate Limit & Fail-Closed Moderation
- **Choice:** Per-user rolling timestamp window (`5` messages / `10_000 ms`, `HTTP 429`) and a pluggable `moderateMessage(text)` hook returning `{ allowed, reason }` that **fails closed** (`HTTP 503` on error, `HTTP 422` on rejection).
- **Why:**
  - **Rolling vs. fixed window:** Tracking individual timestamps prevents the boundary burst exploit where a user sends 5 messages at `0:09` and 5 more at `0:11`.
  - **Fail-closed moderation:** If the external AI moderation provider (Gemini/Groq on Day 4) times out or errors, returning `503` ensures unmoderated or abusive content is never persisted to PostgreSQL or broadcast to live fans.
  - **Pluggable contract:** Starting with a fast deterministic filter returning `{ allowed, reason }` lets Day 4 drop in an LLM moderator without modifying the chat route.

## AI Layer: Decoupled Commentary Worker, Grounded Ask the Match & Live AI Moderation
- **Choice:** Single `aiClient.js` helper wrapping `@google/genai` (`gemini-3.5-flash-lite`, lazy client initialization), a separate polling `commentaryWorker.js` (`2000 ms`), code-first `POST /api/matches/:matchId/ask`, and hybrid local + Gemini JSON moderation in `moderation.js`.
- **Why:**
  - **Non-blocking simulator:** LLM latency or rate limits can never stall the 3-second delivery tick or delay score updates. Every ball starts `pending` and receives either `'ai'` or clearly labeled `'fallback'` commentary asynchronously.
  - **Anti-hallucination grounding:** PostgreSQL is the sole source of truth. Numbers (`overs`, `crr`, `wickets`, `last 5 balls`) are computed in JavaScript before calling Gemini, and unsupported questions are refused cleanly before touching the LLM.
  - **Single AI boundary:** Centralizing SDK setup in `aiClient.js` (with lazy `GEMINI_API_KEY` loading so ES module import order never freezes it as `null`) makes swapping models or providers a one-file change.
  - **Defense-in-depth chat moderation:** Fast local regex check catches obvious abuse immediately without an API call, while Gemini (`responseMimeType: 'application/json'`) catches subtle toxicity/spam. Unexpected non-quota errors fail closed (`HTTP 503`); on `429 RESOURCE_EXHAUSTED` quota exhaustion, moderation enters a timed cooldown and falls back to the strict local safety filter so chat stays usable while still rejecting abusive messages (`422`).
  - **Quota protection:** `commentaryWorker.js` processes at most 1 ball per tick, skips calling Gemini for stale backlog deliveries older than 60 seconds (writing factual `[Fallback]` immediately), and pauses AI calls on `429` cooldown so daily free-tier quota is preserved for live balls, chat moderation, and Ask the Match.






