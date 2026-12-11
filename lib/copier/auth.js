// Who is calling: the master program, a client's copier, or a signed-in member.
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { createClient } from "@supabase/supabase-js";
import { q } from "./db";

export const sha256 = (s) => createHash("sha256").update(s).digest("hex");

export function bearer(req) {
  const h = req.headers.get("authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
}

// The master program sends COPIER_MASTER_KEY in the X-WCU-Key header.
export function isMaster(req) {
  const want = process.env.COPIER_MASTER_KEY || "";
  const got = req.headers.get("x-wcu-key") || "";
  if (want.length < 24 || got.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

// A client's copier sends its access code as a Bearer token. Returns the client row or null.
export async function clientFromCode(req) {
  const code = bearer(req);
  if (!code || code.length > 64) return null;
  const { rows } = await q(
    "select user_id, status, pause_reason from wcu.clients where access_code_hash = $1",
    [sha256(normaliseCode(code))]
  );
  return rows[0] || null;
}

// Codes look like WCU-7K2Q-M9XD-4TPF-HB3R: 16 random characters without look-alikes (0/O, 1/I/L).
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export function newAccessCode() {
  const bytes = randomBytes(16);
  let s = "";
  for (const b of bytes) s += ALPHABET[b % ALPHABET.length];
  return `WCU-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}`;
}
export const normaliseCode = (c) => c.toUpperCase().replace(/\s+/g, "");

// A signed-in member: the browser sends its Supabase session token as a Bearer token.
export async function memberFromSession(req) {
  const token = bearer(req);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !url || !anon) return null;
  const supabase = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) return null;
  return data.user;
}
