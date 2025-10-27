import "dotenv/config";
import express from "express";
import cors from "cors";
import { GoogleGenerativeAI } from "@google/generative-ai";
import {
  initDb,
  getCachedBriefing,
  saveBriefing,
  cleanupExpired,
  pingDb,
} from "./db.js";

const app = express();
const PORT = process.env.PORT || 8787;
const START_MODEL = process.env.GEMINI_MODEL || "gemini-1.5-flash";

app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", async (_req, res) => {
  const hasKey = Boolean(process.env.GEMINI_API_KEY);
  const hasDb = Boolean(process.env.DATABASE_URL);
  let dbConnected = false;
  if (hasDb) {
    try {
      dbConnected = await pingDb();
    } catch {}
  }
  res.json({ ok: true, hasKey, hasDb, dbConnected });
});

// List available models from the API (debug aid)
app.get("/api/models", async (_req, res) => {
  console.log("[/api/models] Listing available models...");
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(500).json({ error: "Missing GEMINI_API_KEY" });
  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1/models?key=${apiKey}`
    );
    const j = await r.json();
    res.status(r.ok ? 200 : 500).json(j);
  } catch (e) {
    res.status(500).json({
      error: "Failed to list models",
      details: String(e?.message || e),
    });
  }
});

app.post("/api/generate", async (req, res) => {
  console.log(
    `[/api/generate] start; model=${
      process.env.GEMINI_MODEL || "(default: gemini-1.5-flash)"
    }`
  );
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "Missing GEMINI_API_KEY environment variable in server runtime.",
      how_to_fix:
        "Create a .env file at project root with GEMINI_API_KEY=your_key and restart the server.",
    });
  }

  try {
    // Cache key: fixed for this briefing flavor; can be extended using request body in future
    const CACHE_KEY = "tech-briefing-10-v1";

    // Enforce TTL and try cached value first
    console.log("[/api/generate] cleanupExpired -> 24h");
    await cleanupExpired(24);
    const cached = await getCachedBriefing(CACHE_KEY, 24);
    if (cached) {
      console.log("[/api/generate] returning cached briefing");
      return res.json(cached);
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    // Prefer stable v1 model names; allow override via GEMINI_MODEL
    // Known-good options: "gemini-1.5-flash", "gemini-1.5-flash-8b", "gemini-1.5-pro"
    const modelName = process.env.GEMINI_MODEL || "gemini-2.5-pro";
    const model = genAI.getGenerativeModel(
      { model: modelName },
      { apiVersion: "v1" }
    );

    const prompt = `You are a market briefing assistant. Generate a concise briefing for exactly 10 technology companies and startups (mix of large caps and notable startups). For each item return:
- name: company/startup name
- summary: one-sentence plain-English description of what they do
- why_it_matters: one sentence on impact or significance for tech/business
- recent_news: one sentence with recent notable news or milestone (approx. last 12 months)

Return ONLY strict minified JSON with this schema:
{
  "briefings": [
    { "name": string, "summary": string, "why_it_matters": string, "recent_news": string },
    ... x10 items total
  ]
}
No markdown fences, no commentary, no extra keys.`;

    console.time("gemini.generateContent");
    const result = await model.generateContent({
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }],
        },
      ],
    });
    console.timeEnd("gemini.generateContent");

    const text = result.response.text();
    console.log(`[/api/generate] raw response length=${text?.length ?? 0}`);

    const { parsed, debug_preview } = safeParseJson(text);
    if (!parsed) {
      console.warn("[/api/generate] parse failed; preview:", debug_preview);
      return res.status(502).json({
        error: "AI response was not valid JSON",
        debug_preview,
        hint: "We attempted to extract a JSON object from the AI output but failed. Please retry.",
      });
    }

    // Sanity: enforce exactly 10 items if present
    if (!parsed.briefings || !Array.isArray(parsed.briefings)) {
      return res.status(502).json({
        error: "Parsed JSON missing briefings[] array",
        debug_preview,
      });
    }
    if (parsed.briefings.length !== 10) {
      parsed.briefings = parsed.briefings.slice(0, 10);
    }

    // Save to DB cache (best-effort)
    const saved = await saveBriefing(CACHE_KEY, parsed);
    console.log(`[/api/generate] saveBriefing -> ${saved ? "ok" : "failed"}`);
    res.json(parsed);
  } catch (err) {
    console.error("[/api/generate] error:", err);
    res.status(500).json({
      error: "Failed to generate briefing",
      details: String(err?.message || err),
      hint: "Model may be unsupported for API v1. Try setting GEMINI_MODEL to a supported model (e.g., gemini-1.5-flash). You can GET /api/models to see what's available to your key.",
    });
  }
});

function safeParseJson(text) {
  const preview = (s) => s.replace(/\s+/g, " ").slice(0, 500);
  // Try code-fence style
  const fenceMatch = text.match(/```(?:json)?\n([\s\S]*?)```/i);
  if (fenceMatch) {
    try {
      return {
        parsed: JSON.parse(fenceMatch[1]),
        debug_preview: preview(fenceMatch[1]),
      };
    } catch {}
  }
  // Try first {...last}
  const first = text.indexOf("{");
  const last = text.lastIndexOf("}");
  if (first !== -1 && last !== -1 && last > first) {
    const slice = text.slice(first, last + 1);
    try {
      return { parsed: JSON.parse(slice), debug_preview: preview(slice) };
    } catch {}
  }
  // Give up
  return { parsed: null, debug_preview: preview(text) };
}

// Initialize DB (if configured) then start server
(async () => {
  try {
    console.log(
      `[Startup] PORT=${PORT}, GEMINI_MODEL=${START_MODEL}, hasKey=${Boolean(
        process.env.GEMINI_API_KEY
      )}, hasDbEnv=${Boolean(process.env.DATABASE_URL)}`
    );
    const dbReady = await initDb();
    if (dbReady) {
      const ok = await pingDb();
      console.log(`[DB] Ready (table ensured). Caching enabled. ping=${ok}`);
    } else {
      console.log("[DB] Skipped (DATABASE_URL missing). Caching disabled.");
    }
  } catch (e) {
    console.warn("[DB] Init failed:", e?.message || e);
  }
  app
    .listen(PORT, () => {
      console.log(`API server listening on http://localhost:${PORT}`);
    })
    .on("error", (e) => {
      console.error(`[Startup] Failed to listen on :${PORT}:`, e?.message || e);
    });
})();
