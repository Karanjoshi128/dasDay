import pg from "pg";

const { Pool } = pg;

const CONNECTION_STRING = process.env.DATABASE_URL;
let pool = null;

function getPool() {
  if (!CONNECTION_STRING) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: CONNECTION_STRING,
      ssl: { rejectUnauthorized: false }, // Neon requires SSL
    });
    try {
      const u = new URL(CONNECTION_STRING);
      console.log(
        `[DB] Creating pg pool -> host: ${
          u.hostname
        }, database: ${u.pathname.replace("/", "")}, ssl: on`
      );
    } catch {
      console.log(
        `[DB] Creating pg pool (could not parse DATABASE_URL for display)`
      );
    }
  }
  return pool;
}

export async function initDb() {
  const db = getPool();
  if (!db) {
    console.warn("[DB] DATABASE_URL not set; caching is disabled.");
    return false;
  }
  console.log("[DB] Ensuring briefings table exists...");
  await db.query(`
    CREATE TABLE IF NOT EXISTS briefings (
      id SERIAL PRIMARY KEY,
      cache_key TEXT NOT NULL UNIQUE,
      content JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  console.log("[DB] briefings table ensured.");
  return true;
}

function ttlThresholdDate(ttlHours = 24) {
  const ms = Math.max(1, Number(ttlHours)) * 60 * 60 * 1000;
  return new Date(Date.now() - ms);
}

export async function pingDb() {
  const db = getPool();
  if (!db) return false;
  try {
    await db.query("SELECT 1");
    return true;
  } catch (e) {
    console.warn("[DB] ping failed:", e?.message || e);
    return false;
  }
}

export async function cleanupExpired(ttlHours = 24) {
  const db = getPool();
  if (!db) return;
  const threshold = ttlThresholdDate(ttlHours);
  try {
    const result = await db.query(
      "DELETE FROM briefings WHERE created_at < $1",
      [threshold]
    );
    console.log(
      `[DB] cleanupExpired: ttl=${ttlHours}h, deleted=${result.rowCount}`
    );
  } catch (e) {
    console.warn("[DB] cleanupExpired failed:", e?.message || e);
  }
}

export async function getCachedBriefing(cacheKey, ttlHours = 24) {
  const db = getPool();
  if (!db) return null;
  const threshold = ttlThresholdDate(ttlHours);
  try {
    const { rows } = await db.query(
      "SELECT content, created_at FROM briefings WHERE cache_key = $1 AND created_at >= $2 LIMIT 1",
      [cacheKey, threshold]
    );
    const row = rows?.[0];
    if (row) {
      const ageMs = Date.now() - new Date(row.created_at).getTime();
      const ageMin = Math.round(ageMs / 60000);
      console.log(`[DB] Cache HIT for key='${cacheKey}', age=${ageMin}m`);
      return row.content;
    }
    console.log(`[DB] Cache MISS for key='${cacheKey}'`);
    return null;
  } catch (e) {
    console.warn("[DB] getCachedBriefing failed:", e?.message || e);
    return null;
  }
}

export async function saveBriefing(cacheKey, content) {
  const db = getPool();
  if (!db) return false;
  try {
    const result = await db.query(
      `INSERT INTO briefings (cache_key, content) VALUES ($1, $2)
       ON CONFLICT (cache_key) DO UPDATE SET content = EXCLUDED.content, created_at = NOW()`,
      [cacheKey, content]
    );
    console.log(
      `[DB] Saved briefing for key='${cacheKey}', rowCount=${
        result.rowCount ?? "?"
      }`
    );
    return true;
  } catch (e) {
    console.warn("[DB] saveBriefing failed:", e?.message || e);
    return false;
  }
}
