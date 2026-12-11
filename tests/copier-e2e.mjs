// Run with: npm run test:copier  (builds the site against local stand-ins for Supabase, then tests every copier route)
// End-to-end test of the copier server: real Postgres (PGlite) + fake Supabase login + next start.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import http from "node:http";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const REPO = process.argv[2] || process.cwd();
const PORT = 3130;
const BASE = `http://127.0.0.1:${PORT}`;
const MASTER_KEY = randomBytes(24).toString("hex");
const USERS = {
  "test-a": { id: "11111111-1111-4111-8111-111111111111", email: "a@example.com" },
  "test-b": { id: "22222222-2222-4222-8222-222222222222", email: "b@example.com" },
};

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => {
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);
};

// 1. Database
const db = await PGlite.create();
await db.exec("create schema auth; create table auth.users (id uuid primary key);");
for (const u of Object.values(USERS)) await db.query("insert into auth.users (id) values ($1)", [u.id]);
await db.exec(readFileSync(`${REPO}/supabase/migrations/20261211_copier.sql`, "utf8"));
// running the migration twice must be harmless
await db.exec(readFileSync(`${REPO}/supabase/migrations/20261211_copier.sql`, "utf8"));
const sock = new PGLiteSocketServer({ db, port: 5433, host: "127.0.0.1" });
await sock.start();

// 2. Fake Supabase auth: GET /auth/v1/user with "Bearer test-a" returns user a
const auth = http.createServer((req, res) => {
  const tok = (req.headers.authorization || "").replace(/^Bearer /, "");
  const u = USERS[tok];
  res.setHeader("content-type", "application/json");
  if (req.url.startsWith("/auth/v1/user") && u) {
    res.end(JSON.stringify({ id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() }));
  } else {
    res.statusCode = 401;
    res.end(JSON.stringify({ code: 401, msg: "invalid JWT" }));
  }
});
await new Promise((r) => auth.listen(54321, "127.0.0.1", r));

// 3. The site
const next = spawn("npx", ["next", "start", "-p", String(PORT)], {
  cwd: REPO,
  env: { ...process.env, DATABASE_URL: "postgres://postgres@127.0.0.1:5433/postgres", PG_POOL_MAX: "1", COPIER_MASTER_KEY: MASTER_KEY },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true, // own process group, so the whole server can be stopped at the end
});
let serverLog = "";
next.stdout.on("data", (d) => (serverLog += d));
next.stderr.on("data", (d) => (serverLog += d));
for (let i = 0; i < 60; i++) {
  try { await fetch(BASE + "/api/env-check"); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
}

const j = (r) => r.json();
const master = (body, key = MASTER_KEY) =>
  fetch(BASE + "/api/copier/master", { method: "POST", headers: { "content-type": "application/json", "x-wcu-key": key }, body: JSON.stringify(body) });
const feed = (code, fmt = "txt") => fetch(`${BASE}/api/copier/feed?format=${fmt}`, { headers: { authorization: `Bearer ${code}` } });
const me = (tok, init = {}) => fetch(BASE + "/api/copier/me", { ...init, headers: { ...(init.headers || {}), authorization: `Bearer ${tok}`, "content-type": "application/json" } });
const report = (code, body) => fetch(BASE + "/api/copier/report", { method: "POST", headers: { authorization: `Bearer ${code}`, "content-type": "application/json" }, body: JSON.stringify(body) });

try {
  const now = Math.floor(Date.now() / 1000);
  const pos = { ticket: 5001, symbol: "XAUUSDm", base: "XAUUSD", side: "BUY", volume: 0.5, price: 4481.25, sl: 4476.25, tp: 4486.25, age: 3 };

  // Members area
  let r = await me("nobody");
  check("members area refuses an unknown session", r.status === 401);
  r = await me("test-a").then(j);
  check("new member has no code yet", r.ok && r.hasCode === false && r.status === "none");
  const codeA = (await me("test-a", { method: "POST", body: JSON.stringify({ action: "new_code" }) }).then(j)).code;
  const codeB = (await me("test-b", { method: "POST", body: JSON.stringify({ action: "new_code" }) }).then(j)).code;
  check("access code looks like WCU-XXXX-XXXX-XXXX-XXXX", /^WCU-[2-9A-HJKMNP-Z]{4}(-[2-9A-HJKMNP-Z]{4}){3}$/.test(codeA), codeA.slice(0, 8) + "…");
  r = await me("test-a").then(j);
  check("member now has a code, shown only by its last 4", r.hasCode && r.codeHint === codeA.slice(-4) && !JSON.stringify(r).includes(codeA));
  const stored = await db.query("select access_code_hash from wcu.clients where email = 'a@example.com'");
  check("only a hash of the code is stored", stored.rows[0].access_code_hash.length === 64 && !stored.rows[0].access_code_hash.includes(codeA));

  // Master
  r = await master({ positions: [] }, "wrong-key-wrong-key-wrong-key-xx");
  check("master refuses a wrong key", r.status === 401);
  r = await master({ positions: [{ ...pos, side: "LONG" }] });
  check("master refuses a bad position", r.status === 400);
  r = await master({ balance: 10000, equity: 10012.5, currency: "USD", positions: [pos] }).then(j);
  check("master posts one open position", r.ok && r.open === 1);
  const seq1 = r.seq;
  await new Promise((res) => setTimeout(res, 1100));
  r = await master({ balance: 10000, equity: 10015, currency: "USD", positions: [{ ...pos, age: 5 }] }).then(j);
  check("same positions a second later don't bump the sequence", r.seq === seq1, `seq ${seq1} → ${r.seq}`);

  // Copier feed
  r = await feed("WCU-AAAA-BBBB-CCCC-DDDD");
  check("feed refuses an unknown code", r.status === 401 && (await r.text()).startsWith("ERR;"));
  let txt = await feed(codeA).then((x) => x.text());
  let lines = txt.trim().split("\n");
  check("feed header says active", /^OK;active=1;reason=;seq=\d+;poll=1000;now=\d+;mage=\d+;mbal=10000/.test(lines[0]), lines[0]);
  const f = lines[1].split(";");
  const openedAt = Number(f[9]);
  check("feed lists the master position", f.slice(0, 9).join(";") === "P;5001;XAUUSDm;XAUUSD;BUY;0.5;4481.25;4476.25;4486.25", lines[1]);
  check("open time is the server's now minus the master's age", Math.abs(openedAt - (now - 3)) <= 2, `${now - openedAt}s ago`);
  txt = await feed(codeA.toLowerCase().replace(/-/g, " - ").replace(/ /g, "")).then((x) => x.status);
  check("code works typed in lower case", txt === 200);

  // Stop loss moved to break-even, then a partial close
  r = await master({ balance: 10000, equity: 10030, currency: "USD", positions: [{ ...pos, sl: 4481.25 }] }).then(j);
  check("moving the stop loss bumps the sequence", r.seq === seq1 + 1);
  r = await master({ balance: 10000, equity: 10030, currency: "USD", positions: [{ ...pos, sl: 4481.25, volume: 0.25 }] }).then(j);
  check("partial close bumps the sequence", r.seq === seq1 + 2);
  lines = (await feed(codeB).then((x) => x.text())).trim().split("\n");
  check("second client sees the reduced volume and new stop", lines[1].includes(";0.25;4481.25;4481.25;"), lines[1]);
  check("open time doesn't drift as the master keeps reporting", Number(lines[1].split(";")[9]) === openedAt);

  // Pause switch on the master
  r = await master({ balance: 10000, equity: 10030, currency: "USD", paused: true, positions: [{ ...pos, sl: 4481.25, volume: 0.25 }] }).then(j);
  lines = (await feed(codeA).then((x) => x.text())).trim().split("\n");
  check("master pause switches copiers to inactive", lines[0].includes("active=0;reason=Copying paused by Winners Circle"), lines[0]);
  check("…but positions are still listed so closes still copy", lines.length === 2);
  await master({ balance: 10000, equity: 10030, currency: "USD", paused: false, positions: [{ ...pos, sl: 4481.25, volume: 0.25 }] });

  // Copier reports in
  r = await report(codeA, {
    account: { login: 51234567, server: "Demo-Server", currency: "USD", balance: 500, equity: 503.2, risk_pct: 2, ea_version: "1.00" },
    copies: [{ master_ticket: 5001, client_ticket: 9001, status: "open", symbol: "XAUUSD", side: "BUY", volume: 0.02, open_price: 4481.4, opened_at: now - 2 }],
  }).then(j);
  check("copier report accepted", r.ok && r.status === "active");
  r = await me("test-a").then(j);
  check("members area shows the copier online", r.online === true && r.account.login === "•••567" && r.account.server === "Demo-Server");
  check("members area shows the open copy", r.copies.length === 1 && r.copies[0].status === "open" && r.copies[0].volume === 0.02);
  r = await me("test-b").then(j);
  check("other member doesn't see it", r.copies.length === 0 && r.account === null);

  // Master closes everything
  r = await master({ balance: 10030, equity: 10030, currency: "USD", positions: [] }).then(j);
  lines = (await feed(codeA).then((x) => x.text())).trim().split("\n");
  check("closed position leaves the feed", r.open === 0 && lines.length === 1);
  const mp = await db.query("select closed_at is not null as closed, volume::float as v, sl::float as sl from wcu.master_positions where ticket = 5001");
  check("master history records the close", mp.rows[0].closed && mp.rows[0].v === 0.25 && mp.rows[0].sl === 4481.25);
  await report(codeA, {
    account: { login: 51234567, server: "Demo-Server", currency: "USD", balance: 510, equity: 510, risk_pct: 2, ea_version: "1.00" },
    copies: [{ master_ticket: 5001, client_ticket: 9001, status: "closed", close_price: 4486.3, profit: 10.1, closed_at: now }],
  });
  r = await me("test-a").then(j);
  check("closed copy keeps its open details and adds the result", r.copies[0].status === "closed" && r.copies[0].profit === 10.1 && r.copies[0].openPrice === 4481.4);

  // Client paused (e.g. unpaid statement) and a new code replacing the old one
  await db.query("update wcu.clients set status = 'paused', pause_reason = 'Unpaid statement' where email = 'b@example.com'");
  lines = (await feed(codeB).then((x) => x.text())).trim().split("\n");
  check("paused client gets active=0 with the reason", lines[0].includes("active=0;reason=Unpaid statement"), lines[0]);
  const codeA2 = (await me("test-a", { method: "POST", body: JSON.stringify({ action: "new_code" }) }).then(j)).code;
  check("old code stops working after a new one is made", (await feed(codeA)).status === 401 && (await feed(codeA2)).status === 200);

  // Master goes quiet for over 30 s
  await db.query("update wcu.master_state set updated_at = now() - interval '45 seconds'");
  lines = (await feed(codeA2).then((x) => x.text())).trim().split("\n");
  check("silent master stops new copies", lines[0].includes("active=0;reason=Master offline"), lines[0]);

  // Speed of the hot path
  await master({ balance: 10030, equity: 10030, currency: "USD", positions: [pos] });
  const t0 = Date.now();
  for (let i = 0; i < 100; i++) await feed(codeA2).then((x) => x.text());
  const ms = (Date.now() - t0) / 100;
  check("feed answers quickly", ms < 50, `${ms.toFixed(1)} ms per request locally`);
} catch (e) {
  fail++;
  console.log("CRASH", e);
} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log(serverLog.split("\n").filter((l) => /error|Error/.test(l)).slice(0, 20).join("\n"));
  try { process.kill(-next.pid, "SIGTERM"); } catch {}
  auth.close();
  await sock.stop();
  process.exit(fail ? 1 : 0);
}
