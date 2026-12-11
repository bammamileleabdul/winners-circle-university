// The master program (WCU_Master.mq5) posts its open positions here every second or so.
import { isMaster } from "../../../../lib/copier/auth";
import { tx } from "../../../../lib/copier/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);

function cleanPosition(p) {
  const ticket = num(p?.ticket);
  const volume = num(p?.volume);
  const price = num(p?.price);
  const sl = num(p?.sl ?? 0);
  const tp = num(p?.tp ?? 0);
  // Seconds since the master opened it, measured on the broker's own clock (time zones don't matter)
  const age = num(p?.age);
  const side = p?.side === "BUY" || p?.side === "SELL" ? p.side : null;
  const symbol = typeof p?.symbol === "string" ? p.symbol.trim().slice(0, 32) : "";
  const base = typeof p?.base === "string" ? p.base.trim().toUpperCase().slice(0, 16) : "";
  if (!Number.isInteger(ticket) || ticket <= 0 || !side || !symbol) return null;
  if (!(volume > 0) || !(price > 0) || !(sl >= 0) || !(tp >= 0) || !Number.isInteger(age)) return null;
  return { ticket, symbol, base, side, volume, price, sl, tp, age: Math.max(0, age) };
}

export async function POST(req) {
  if (!isMaster(req)) return Response.json({ ok: false, error: "Wrong master key" }, { status: 401 });

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Body must be JSON" }, { status: 400 });
  }
  if (!Array.isArray(body?.positions) || body.positions.length > 200) {
    return Response.json({ ok: false, error: "positions must be a list" }, { status: 400 });
  }
  const positions = body.positions.map(cleanPosition);
  if (positions.some((p) => !p)) return Response.json({ ok: false, error: "A position has missing or bad fields" }, { status: 400 });
  positions.sort((a, b) => a.ticket - b.ticket);

  const balance = Number.isFinite(body.balance) ? body.balance : null;
  const equity = Number.isFinite(body.equity) ? body.equity : null;
  const currency = typeof body.currency === "string" ? body.currency.slice(0, 8) : null;
  const paused = body.paused === true;

  const seq = await tx(async (db) => {
    const prev = await db.query("select positions, paused from wcu.master_state where id = 1 for update");
    // A position keeps the open time the server first gave it; a new one is dated now minus its age (UTC)
    const now = Math.floor(Date.now() / 1000);
    const known = new Map((prev.rows[0]?.positions ?? []).map((p) => [p.ticket, p.time]));
    for (const p of positions) {
      p.time = known.get(p.ticket) ?? now - p.age;
      delete p.age;
    }
    // Postgres reorders JSON keys, so compare the fields in a fixed order
    const canon = (list) => JSON.stringify(list.map((p) => [p.ticket, p.symbol, p.base, p.side, p.volume, p.price, p.sl, p.tp, p.time]));
    const changed = canon(prev.rows[0]?.positions ?? []) !== canon(positions) || (prev.rows[0]?.paused ?? false) !== paused;
    const upd = await db.query(
      `update wcu.master_state
          set positions = $1::jsonb, seq = seq + $2, balance = $3, equity = $4, currency = $5,
              paused = $6, updated_at = now()
        where id = 1
      returning seq`,
      [JSON.stringify(positions), changed ? 1 : 0, balance, equity, currency, paused]
    );
    if (changed) {
      for (const p of positions) {
        await db.query(
          `insert into wcu.master_positions (ticket, symbol, base, side, volume, open_price, sl, tp, opened_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, to_timestamp($9))
           on conflict (ticket) do update set volume = excluded.volume, sl = excluded.sl, tp = excluded.tp`,
          [p.ticket, p.symbol, p.base, p.side, p.volume, p.price, p.sl || null, p.tp || null, p.time]
        );
      }
      await db.query(
        "update wcu.master_positions set closed_at = now() where closed_at is null and not (ticket = any($1::bigint[]))",
        [positions.map((p) => p.ticket)]
      );
    }
    return Number(upd.rows[0].seq);
  });

  return Response.json({ ok: true, seq, open: positions.length });
}
