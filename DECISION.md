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
