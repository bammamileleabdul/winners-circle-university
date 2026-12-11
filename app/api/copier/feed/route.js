// Each client's copier (WCU_Copier.mq5) asks here, about once a second, which positions the master
// has open. It answers in a plain-text format that's easy to read in MQL5 (?format=txt), or JSON.
//
// Text format, one record per line, fields separated by ";":
//   OK;active=1;reason=;seq=12;poll=1000;now=1765500000;mage=1;mbal=10000.00
//   P;ticket;symbol;base;side;volume;price;sl;tp;time
// time is when the master opened the position, in UTC seconds; compare it with now from the first line.
import { clientFromCode } from "../../../../lib/copier/auth";
import { q } from "../../../../lib/copier/db";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const POLL_MS = Number(process.env.COPIER_POLL_MS || 1000);
// If the master hasn't reported for this long, copiers stop opening new trades.
const MASTER_STALE_S = 30;

export async function GET(req) {
  const txt = new URL(req.url).searchParams.get("format") === "txt";
  const fail = (status, error) =>
    txt
      ? new Response(`ERR;${error}\n`, { status, headers: { "content-type": "text/plain", "cache-control": "no-store" } })
      : Response.json({ ok: false, error }, { status, headers: { "cache-control": "no-store" } });

  const client = await clientFromCode(req);
  if (!client) return fail(401, "Unknown access code");
  if (client.status === "blocked") return fail(403, "This access code is blocked");

  const { rows } = await q(
    `select seq, positions, paused, balance, extract(epoch from now() - updated_at)::int as age
       from wcu.master_state where id = 1`
  );
  const m = rows[0];
  const now = Math.floor(Date.now() / 1000);
  let reason = "";
  if (client.status === "paused") reason = client.pause_reason || "Paused";
  else if (m.paused) reason = "Copying paused by Winners Circle";
  else if (m.age > MASTER_STALE_S) reason = "Master offline";
  const active = reason === "";
  const positions = m.positions || [];

  if (!txt) {
    return Response.json(
      { ok: true, active, reason, seq: Number(m.seq), poll_ms: POLL_MS, now, master_age: m.age, master_balance: Number(m.balance) || 0, positions },
      { headers: { "cache-control": "no-store" } }
    );
  }
  const clean = (s) => String(s).replace(/[;\n\r]/g, " ");
  const lines = [
    `OK;active=${active ? 1 : 0};reason=${clean(reason)};seq=${m.seq};poll=${POLL_MS};now=${now};mage=${m.age};mbal=${Number(m.balance) || 0}`,
    ...positions.map((p) => ["P", p.ticket, clean(p.symbol), clean(p.base || ""), p.side, p.volume, p.price, p.sl, p.tp, p.time].join(";")),
  ];
  return new Response(lines.join("\n") + "\n", {
    headers: { "content-type": "text/plain", "cache-control": "no-store" },
  });
}
