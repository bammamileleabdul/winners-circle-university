// Server-only connection to the copier database (Supabase Postgres).
// DATABASE_URL is the Supabase "Transaction pooler" connection string (port 6543), set in Vercel.
import pg from "pg";

let pool;

function getPool() {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    pool = new pg.Pool({
      connectionString: url,
      max: Number(process.env.PG_POOL_MAX || 3),
      idleTimeoutMillis: 10_000,
      // Supabase requires SSL; its certificate isn't signed by a public authority, so it isn't verified here.
      ssl: local ? false : { rejectUnauthorized: false },
    });
  }
  return pool;
}

export async function q(text, params = []) {
  return getPool().query(text, params);
}

// Runs fn(client) inside one transaction.
export async function tx(fn) {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const out = await fn(client);
    await client.query("commit");
    return out;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
