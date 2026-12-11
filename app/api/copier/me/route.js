// The members area: a signed-in client sees their copier status, and can create a new access code.
import { memberFromSession, newAccessCode, sha256 } from "../../../../lib/copier/auth";
import { q } from "../../../../lib/copier/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ONLINE_S = 45; // the copier reports every ~10 s, so 45 s of silence means it's offline

export async function GET(req) {
  const user = await memberFromSession(req);
  if (!user) return Response.json({ ok: false, error: "Sign in again" }, { status: 401 });

  const [client, account, copies, master] = await Promise.all([
    q("select status, pause_reason, access_code_hint, created_at from wcu.clients where user_id = $1", [user.id]),
    q(
      `select login_masked, server, currency, balance, equity, risk_pct, ea_version,
              extract(epoch from now() - last_seen)::int as seen_ago
         from wcu.accounts where user_id = $1`,
      [user.id]
    ),
    q(
      `select master_ticket, client_ticket, status, reason, symbol, side, volume, open_price, close_price, profit,
              extract(epoch from coalesce(opened_at, updated_at))::bigint as opened_at,
              extract(epoch from closed_at)::bigint as closed_at
         from wcu.copies where user_id = $1
        order by coalesce(opened_at, updated_at) desc limit 25`,
      [user.id]
    ),
    q("select paused, extract(epoch from now() - updated_at)::int as age from wcu.master_state where id = 1"),
  ]);

  const c = client.rows[0];
  const a = account.rows[0];
  return Response.json(
    {
      ok: true,
      hasCode: !!c?.access_code_hint,
      codeHint: c?.access_code_hint || null,
      status: c?.status || "none",
      pauseReason: c?.pause_reason || null,
      online: !!a && a.seen_ago !== null && a.seen_ago <= ONLINE_S,
      account: a
        ? { login: a.login_masked, server: a.server, currency: a.currency, balance: Number(a.balance), equity: Number(a.equity), riskPct: Number(a.risk_pct), version: a.ea_version, seenAgo: a.seen_ago }
        : null,
      copies: copies.rows.map((r) => ({
        masterTicket: Number(r.master_ticket),
        status: r.status,
        reason: r.reason,
        symbol: r.symbol,
        side: r.side,
        volume: r.volume === null ? null : Number(r.volume),
        openPrice: r.open_price === null ? null : Number(r.open_price),
        closePrice: r.close_price === null ? null : Number(r.close_price),
        profit: r.profit === null ? null : Number(r.profit),
        openedAt: r.opened_at === null ? null : Number(r.opened_at),
        closedAt: r.closed_at === null ? null : Number(r.closed_at),
      })),
      masterPaused: !!master.rows[0]?.paused,
      masterOnline: (master.rows[0]?.age ?? 9999) <= 30,
    },
    { headers: { "cache-control": "no-store" } }
  );
}

// { action: "new_code" } makes a new access code. It's returned once and only its hash is kept,
// so any copier using the old code stops working.
export async function POST(req) {
  const user = await memberFromSession(req);
  if (!user) return Response.json({ ok: false, error: "Sign in again" }, { status: 401 });
  let body = {};
  try {
    body = await req.json();
  } catch {}
  if (body?.action !== "new_code") return Response.json({ ok: false, error: "Unknown action" }, { status: 400 });

  const code = newAccessCode();
  await q(
    `insert into wcu.clients (user_id, email, access_code_hash, access_code_hint)
     values ($1, $2, $3, $4)
     on conflict (user_id) do update set email = excluded.email,
       access_code_hash = excluded.access_code_hash, access_code_hint = excluded.access_code_hint`,
    [user.id, user.email || null, sha256(code), code.slice(-4)]
  );
  return Response.json({ ok: true, code, codeHint: code.slice(-4) }, { headers: { "cache-control": "no-store" } });
}
