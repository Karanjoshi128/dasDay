# Market Matters Now

A minimal Vite + React app with a glowing neon purple/black theme and a single “Generate” button. Clicking it calls a tiny Express API that uses Google Gemini to produce a briefing for 10 tech companies and startups. Optionally, responses are cached in Neon Postgres for 24 hours to avoid unnecessary re-generation.

## Features

- Neon purple/black theme UI
- Single button: Generate
- Backend: Express endpoint `/api/generate`
- Model: Gemini 1.5 Flash via `@google/generative-ai`
- Robust JSON parsing on the server with a helpful debug preview on parse errors
- Optional 24h cache in Neon Postgres (set `DATABASE_URL`) with automatic cleanup

## Prerequisites

- Node.js 18+ and npm
- A Google Gemini API key (get one from Google AI Studio)

## Setup (Windows PowerShell)

1. Clone or open this project folder.

2. Copy `.env.example` to `.env` and paste your keys:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set at minimum your Gemini key; optionally add Neon Postgres for caching:

```
GEMINI_API_KEY=your_real_key_here
PORT=8787
GEMINI_MODEL=gemini-1.5-flash # optional; defaults to gemini-1.5-flash
# Optional: enable Neon Postgres caching (24h TTL)
# Paste your connection string from Neon (use the Pooler host). Example:
# DATABASE_URL=postgresql://neondb_owner:password@ep-xxxx-pooler.c-1.us-east-1.aws.neon.tech/neondb?sslmode=require
DATABASE_URL=
```

3. Install dependencies:

```powershell
npm install
```

4. Run the dev servers (client + API):

```powershell
npm run dev
```

- Frontend: http://localhost:5173
- API: http://localhost:8787

The Vite dev server proxies `/api/*` calls to the API server.

If `DATABASE_URL` is set, the server will log `[DB] Ready (table ensured). Caching enabled.` at startup. Otherwise, caching is skipped.

## Quick API test (optional)

With the dev servers running:

```powershell
# Health check
curl http://localhost:8787/api/health

# Generate briefing
curl -X POST http://localhost:8787/api/generate
```

If JSON parsing ever fails, the API returns 502 with a `debug_preview` snippet to help diagnose the AI output.

If database caching is enabled, the first call generates and stores the result; a subsequent call within 24 hours will return the cached JSON instantly.

## Project structure

```
market-matters-now/
  server/
    index.js          # Express API using Gemini
    db.js             # Neon Postgres cache helpers (optional)
  src/
    App.tsx           # Single-button UI and results rendering
    main.tsx
    index.css         # Neon purple/black theme
  index.html
  vite.config.ts      # Proxy /api to the backend
  package.json        # Scripts and deps
  .env.example        # Copy to .env and set GEMINI_API_KEY
```

## Scripts

- `npm run dev` – run Vite client and Express server together
- `npm run build` – production build for the client
- `npm run preview` – preview the built client

## Notes

- Your Gemini API key lives only in the server `.env`. The client never sees it.
- The API attempts to coerce the model output into valid JSON; if the model returns markdown or extra text, we try to extract a JSON object before failing gracefully.
- If you see a 404/Not Found error for a model, use `GET /api/models` to list models available to your key and set `GEMINI_MODEL` accordingly (e.g., `gemini-1.5-flash`, `gemini-1.5-flash-8b`, `gemini-1.5-pro`).
- For Neon: use the Pooler connection string and ensure TLS (`sslmode=require`). The server already configures SSL for `pg`.
