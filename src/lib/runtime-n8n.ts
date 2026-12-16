import { pool } from "@/db";

let ensured = false;

async function ensureRuntimeConfigTable() {
  if (ensured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS runtime_config (
      key VARCHAR(100) PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  ensured = true;
}

export function normalizeHttpsBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return null;
  }
}

export async function getActiveN8nConfig(): Promise<{
  n8nBaseUrl: string | null;
  updatedAt: string | null;
}> {
  try {
    await ensureRuntimeConfigTable();
    const res = await pool.query<{ value: string; updated_at: Date }>(
      `SELECT value, updated_at FROM runtime_config WHERE key = 'n8n_base_url' LIMIT 1`
    );
    if (res.rows[0]?.value) {
      return {
        n8nBaseUrl: res.rows[0].value,
        updatedAt: res.rows[0].updated_at?.toISOString() ?? null,
      };
    }
  } catch {
    // Fall back to static env var below
  }

  const fallbackWebhook = process.env.N8N_BOOKING_WEBHOOK_URL?.trim();
  if (fallbackWebhook) {
    const base = normalizeHttpsBaseUrl(fallbackWebhook);
    if (base) {
      return { n8nBaseUrl: base, updatedAt: null };
    }
  }

  return { n8nBaseUrl: null, updatedAt: null };
}

export async function setActiveN8nBaseUrl(rawUrl: string): Promise<{
  n8nBaseUrl: string;
  updatedAt: string;
}> {
  const normalized = normalizeHttpsBaseUrl(rawUrl);
  if (!normalized) {
    throw new Error("Invalid n8n base URL");
  }

  await ensureRuntimeConfigTable();
  const res = await pool.query<{ value: string; updated_at: Date }>(
    `
      INSERT INTO runtime_config (key, value, updated_at)
      VALUES ('n8n_base_url', $1, NOW())
      ON CONFLICT (key) DO UPDATE
        SET value = EXCLUDED.value,
            updated_at = NOW()
      RETURNING value, updated_at
    `,
    [normalized]
  );

  return {
    n8nBaseUrl: res.rows[0].value,
    updatedAt: res.rows[0].updated_at.toISOString(),
  };
}
