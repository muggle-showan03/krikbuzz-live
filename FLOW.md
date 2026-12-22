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
