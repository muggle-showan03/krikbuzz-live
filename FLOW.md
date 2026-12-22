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


