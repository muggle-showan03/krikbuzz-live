# AI Usage Log

This project uses AI in **two** distinct ways: (1) runtime AI features inside the application, and (2) AI-assisted development during implementation.

## 1. Runtime AI Features (Inside Krikbuzz Live)
- **Provider / SDK:** Google Gemini via official `@google/genai` SDK (`backend/src/services/aiClient.js`), model **`gemini-3.5-flash-lite`**.
- **Ball-by-Ball Commentary (`backend/src/services/commentaryWorker.js`):**
  - Runs asynchronously outside the 3-second simulator loop.
  - Receives only verified ball JSON (`seq`, `innings`, `runs`, `wicket`, `legal`, `extraType`).
  - Falls back to factual `[Fallback]` templates when `GEMINI_API_KEY` is unavailable, stale backlog (> 60s) is skipped, or `429` quota cooldown is active.
- **Grounded "Ask the Match" (`backend/src/routes/ask.js`):**
  - All stats (`score`, `wickets`, `overs`, `crr`, `last 5 balls`) are computed in JavaScript from PostgreSQL first.
  - Unsupported questions (e.g., stadium temperature, weather, player names) are refused cleanly (`supported: false`) without calling Gemini.
- **Chat Moderation (`backend/src/services/moderation.js`):**
  - Hybrid local regex/obfuscation filter + Gemini strict JSON check (`responseMimeType: 'application/json'`).
  - Unexpected non-quota errors fail closed (`503`); `429 RESOURCE_EXHAUSTED` triggers a timed cooldown falling back to the strict local safety filter.

## 2. AI-Assisted Development Log
| Area | How AI Helped | Human Verification / Corrections |
|---|---|---|
| Project Setup & Prisma | Scaffolding schema, Express routes, and pinning Prisma `6.19.3` (avoiding mismatched `latest` v7/v8 packages) | Verified Neon migration `20261221204800_init`, fixed local DNS (`1.1.1.1`/`8.8.8.8`), and cleaned unpushed initial commit history |
| Auth & Security | Drafting `bcryptjs`, JWT middleware, `zod` schemas, and `prisma/seed.js` | Tested `201`, `409` duplicate signup, `401` wrong password, and `403` fan simulate guard live |
| Simulator & WebSocket Hub | Writing pure `scoring.js`, transactional `matchSimulator.js`, and 4-stage buffered replay `hub.js` | Added `isTickRunning` guard, current-innings tail scoping in `getRunsInOver`, and verified with 50-client `loadTest.js` (`0` missing/dup/out-of-order locally) |
| AI Layer | Integrating `@google/genai`, commentary worker, grounded `/ask`, and hybrid moderation | Caught `404` on `gemini-2.5-flash` and switched to `gemini-3.5-flash-lite`; caught `500/day` quota drain from backlog and throttled worker to fresh balls + `429` cooldown; caught lazy `GEMINI_API_KEY` loading |
| Frontend UI & Polish | Building `useLiveMatch`, `AuthModal`, and redesigning `App.jsx` into a broadcast match-centre theme | Verified `vite build`, `oxlint` (`0` warnings/errors), and replaced generic starter CSS in `index.css` |
| Testing & Deployment | Writing Vitest `contract.test.js`, `loadTest.js`, Render/Vercel config checks, and docs | Fixed `request()` header-spread bug and timeouts in `contract.test.js`; fixed Render unquoted env vars + `NODE_VERSION=24` + `--include=dev`; fixed Vercel `VITE_API_URL` Production target and `VITE_WS_URL` trailing slash; verified `9/9` contract tests on Render and `200` on Vercel |
