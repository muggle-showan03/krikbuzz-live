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

