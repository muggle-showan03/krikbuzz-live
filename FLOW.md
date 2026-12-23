# Application Flows

## Authentication Flow
1. **Signup (`POST /api/auth/signup`)**
   - Validate `name`, `email`, and `password` (min 6 chars) with `zod`.
   - Normalize email to lowercase and check if already registered (return `409 Conflict` if duplicate).
   - Hash password with `bcryptjs` (salt rounds: `10`).
   - Create user in PostgreSQL with `role` strictly forced to `"fan"` (ignoring any client-supplied role).
   - Sign a 7-day JWT containing `{ userId, email, role, name }` and return `201 { token, user }` (never returning `passwordHash`).

2. **Login (`POST /api/auth/login`)**
   - Validate `email` and `password` with `zod`.
   - Look up user by lowercase email and compare password against `passwordHash` using `bcrypt.compare`.
   - Return `401 Unauthorized` with a generic error message if email or password is invalid.
   - Sign and return `200 { token, user }` (excluding `passwordHash`).

3. **Protected & Admin Routes**
   - `requireAuth` reads `Authorization: Bearer <token>`, verifies it with `JWT_SECRET`, attaches `req.user`, or returns `401`.
   - `requireAdmin` verifies `req.user.role === 'admin'`, returning `403 Forbidden` otherwise.

4. **Admin Provisioning**
   - Fans cannot self-register as admins. The initial admin account (`admin@krikbuzz.live`) and `demo` match are seeded idempotently via `backend/prisma/seed.js`.

## Live Ball Flow
1. **Trigger:** Either the background interval (`startSimulator('demo', 3000)`) or an authenticated admin request (`POST /api/matches/:matchId/simulate`) calls `simulateNextBall(matchId)`.
2. **Delivery generation:** `generateRandomDelivery()` produces weighted cricket outcomes (`0`, `1`, `2`, `4`, `6`, `wicket`, `wide`, `no-ball`) with no database dependency.
3. **Atomic persistence (`prisma.$transaction`):**
   - Reads the current `Match` and highest `Ball.seq` for that match, computing `nextSeq = (lastBall?.seq ?? 0) + 1`.
   - If the innings reached `10` wickets or `120` legal balls (20 overs), resets `runs`, `wickets`, and `legalBalls` and toggles `currentInnings` while keeping `seq` strictly increasing.
   - Creates the `Ball` record (`commentaryStatus: 'pending'`) and updates the `Match` totals in one atomic transaction.
4. **Broadcast hook:** After the transaction commits, builds the canonical ball payload (including `overs` and `crr`) and invokes `onBallCreatedCallback` so the WebSocket hub can broadcast it.
5. **Catch-up & read endpoints:** Clients fetch live match state from `GET /api/matches` and missed deliveries from `GET /api/matches/:matchId/balls?since=<seq>`.

## WebSocket Reconnection Flow (`/ws?matchId=demo&since=N`)
1. **Buffering:** As soon as a client connects, it is registered in `state: 'buffering'` with an empty `buffer[]` and `lastSentSeq = since ?? 0`. Any live broadcast that arrives during the DB query is queued into `client.buffer` instead of being dropped or sent out of order.
2. **DB Replay:** If `?since=N` is provided, the hub queries PostgreSQL in parallel for the current `Match` and all `Ball` rows with `seq > N` ordered ascending, sends each with `replayed: true`, and updates `client.lastSentSeq`.
3. **Buffer Flush:** The hub drains `client.buffer` in order, skipping any ball where `seq <= client.lastSentSeq` (eliminating overlaps/duplicates if a ball both returned from the DB query and fired live mid-query), and advances `client.lastSentSeq`.
4. **Live Mode:** `client.buffer` is cleared and `client.state` switches to `'live'`, so future committed simulator broadcasts flow directly to the socket in strict ascending `seq` order.

## Prediction Flow (Over-by-Over)
1. **Open:** Before over `N` bowls its first legal ball (`match.legalBalls <= (N - 1) * 6` in the current innings), authenticated fans can pick a run bucket (`0-5`, `6-10`, or `11+`).
2. **Submit:** `POST /api/matches/:matchId/predictions` validates input with `zod`, checks the backend lock rule against live `Match` state, and inserts a `Prediction` row (`409 Conflict` on duplicate via PostgreSQL `@@unique([userId, matchId, innings, over])`).
3. **Lock:** Once the first legal ball of over `N` is committed (`legalBalls > (N - 1) * 6`), or for any past innings, the backend rejects new predictions for that over with `400`.
4. **Over Completes:** When the 6th legal ball of an over lands (`ball.legal && legalBalls % 6 === 0`), `simulateNextBall` invokes `scoreCompletedOver(matchId, innings, completedOver)`.
5. **Score:** The service sums all runs in that over (including wides and no-balls, scoped to the current innings cycle), awards `10` pts (exact bucket), `3` pts (adjacent bucket), or `0` pts, and marks all pending predictions `scored: true` in a single `prisma.$transaction(...)`.
6. **Leaderboard Broadcast:** If any predictions were scored, the backend aggregates top 20 fan totals via `getLeaderboard(matchId)` and broadcasts a `{ type: 'leaderboard', completedOver, actualRuns, leaderboard }` event over WebSocket (also readable anytime via `GET /api/matches/:matchId/leaderboard`).

## Fan Chat Flow
1. **Authenticate:** `requireAuth` verifies the Bearer JWT and attaches `req.user` (`401` if missing/invalid).
2. **Rate Limit:** `chatRateLimit(5, 10_000)` enforces a rolling 5-messages-per-10-seconds window per `userId`, returning `429 Too Many Requests` when exceeded.
3. **Validate:** `zod` trims whitespace and enforces length `1..300` characters (`400` on invalid input).
4. **Moderate:** `moderateMessage(text)` returns `{ allowed, reason }`. Abusive messages are rejected with `422 Unprocessable Entity` before touching PostgreSQL or WebSocket. If the moderation service throws, the endpoint **fails closed** with `503`.
5. **Persist:** Saves the message to PostgreSQL (`ChatMessage`) with `userId` and `matchId`.
6. **Broadcast:** Calls `broadcastToMatch(matchId, { type: 'chat', message })` so all connected fans receive it in real time (and new arrivals load the latest 50 via `GET /api/matches/:matchId/chat`).

## AI Commentary Worker Flow (Non-Blocking)
1. **Commit first:** The 3-second simulator writes each `Ball` with `commentaryStatus: 'pending'` and broadcasts the score immediately without waiting for Gemini.
2. **Background polling:** `startCommentaryWorker(2000)` runs independently with an `isProcessing` guard, picking up up to 3 `pending` balls newest-first (`seq desc`) so live deliveries always get commentary immediately even after a backlog.
3. **Grounded generation or fallback:** Sends only verified ball facts (`seq`, `innings`, `runs`, `wicket`, `legal`, `extraType`) to `gemini-3.5-flash-lite`. If the AI call fails or lacks an API key, it writes a factual `[Fallback]` line and sets `commentaryStatus: 'fallback'`.
4. **Update & broadcast:** Updates the `Ball` row in PostgreSQL and emits `{ type: 'commentary', matchId, seq, commentary, commentaryStatus }` over WebSocket.

## Grounded "Ask the Match" Flow
1. **Validate & classify:** `POST /api/matches/:matchId/ask` validates question length (`3..200`), loads the live `Match`, and matches against supported categories (`wickets`, `run rate`/`crr`, `score`/`runs`, `last 5`/`recent`).
2. **Refuse unsupported questions:** Anything outside stored data (e.g., weather, stadium temperature, batter names) immediately returns `{ supported: false, answer: ... }` without calling the LLM.
3. **Calculate in code, phrase with AI:** All numbers are computed from PostgreSQL first (`groundedFact`). Gemini is asked only to phrase those JSON facts naturally (never changing numbers), falling back to the deterministic backend summary if the AI call fails.





