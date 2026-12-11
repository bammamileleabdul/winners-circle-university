// Each client's copier reports its MT5 account and what it did with each master position,
// every ten seconds or so. Re-sending the same copy is harmless: rows are matched on master ticket.
import { clientFromCode } from "../../../../lib/copier/auth";
import { tx } from "../../../../lib/copier/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const finite = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : null);
const STATUSES = new Set(["open", "closed", "skipped", "failed"]);

export async function POST(req) {
  const client = await clientFromCode(req);
  if (!client) return Response.json({ ok: false, error: "Unknown access code" }, { status: 401 });
  if (client.status === "blocked") return Response.json({ ok: false, error: "This access code is blocked" }, { status: 403 });

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Body must be JSON" }, { status: 400 });
  }
  const a = body?.account || {};
  const copies = Array.isArray(body?.copies) ? body.copies.slice(0, 200) : [];

  // Only the last three digits of the MT5 login are kept.
  const login = String(a.login ?? "").replace(/\D/g, "");
  const loginMasked = login ? `•••${login.slice(-3)}` : null;

  await tx(async (db) => {
    await db.query(
      `insert into wcu.accounts (user_id, login_masked, server, currency, balance, equity, risk_pct, ea_version, last_seen)
       values ($1, $2, $3, $4, $5, $6, $7, $8, now())
       on conflict (user_id) do update set
         login_masked = excluded.login_masked, server = excluded.server, currency = excluded.currency,
         balance = excluded.balance, equity = excluded.equity, risk_pct = excluded.risk_pct,
         ea_version = excluded.ea_version, last_seen = now()`,
      [client.user_id, loginMasked, str(a.server, 64), str(a.currency, 8), finite(a.balance), finite(a.equity), finite(a.risk_pct), str(a.ea_version, 16)]
    );
    for (const c of copies) {
      const mt = finite(c?.master_ticket);
      if (!Number.isInteger(mt) || mt <= 0 || !STATUSES.has(c?.status)) continue;
      const ts = (v) => (Number.isInteger(v) && v > 0 ? v : null);
      await db.query(
        `insert into wcu.copies (user_id, master_ticket, client_ticket, status, reason, symbol, side, volume,
                                 open_price, close_price, profit, opened_at, closed_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, to_timestamp($12), to_timestamp($13), now())
         on conflict (user_id, master_ticket) do update set
           client_ticket = coalesce(excluded.client_ticket, wcu.copies.client_ticket),
           status = excluded.status,
           reason = excluded.reason,
           symbol = coalesce(excluded.symbol, wcu.copies.symbol),
           side = coalesce(excluded.side, wcu.copies.side),
           volume = coalesce(excluded.volume, wcu.copies.volume),
           open_price = coalesce(excluded.open_price, wcu.copies.open_price),
           close_price = coalesce(excluded.close_price, wcu.copies.close_price),
           profit = coalesce(excluded.profit, wcu.copies.profit),
           opened_at = coalesce(excluded.opened_at, wcu.copies.opened_at),
           closed_at = coalesce(excluded.closed_at, wcu.copies.closed_at),
           updated_at = now()`,
        [
          client.user_id, mt, Number.isInteger(c.client_ticket) ? c.client_ticket : null, c.status, str(c.reason, 120),
          str(c.symbol, 32), c.side === "BUY" || c.side === "SELL" ? c.side : null, finite(c.volume),
          finite(c.open_price), finite(c.close_price), finite(c.profit), ts(c.opened_at), ts(c.closed_at),
        ]
      );
    }
  });

  return Response.json({ ok: true, status: client.status });
}
