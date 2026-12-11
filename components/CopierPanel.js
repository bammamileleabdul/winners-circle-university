"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabaseBrowser";
import { SITE } from "../lib/site";

const money = (n, cur = "USD") =>
  n === null || n === undefined || Number.isNaN(n)
    ? "–"
    : (n < 0 ? "-" : "") + (cur === "USD" ? "$" : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (cur !== "USD" ? ` ${cur}` : "");
const when = (t) =>
  t ? new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–";
const ago = (s) => (s === null || s === undefined ? "never" : s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`);

async function call(method, body) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Sign in again");
  const res = await fetch("/api/copier/me", {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) throw new Error(res.status >= 500 ? "The copier service isn’t switched on yet." : json.error || "Something went wrong");
  return json;
}

export default function CopierPanel() {
  const [me, setMe] = useState(null);
  const [err, setErr] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      setMe(await call("GET"));
      setErr("");
    } catch (e) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const makeCode = async () => {
    if (me?.hasCode && !window.confirm("Make a new code? Any copier using your old code stops until you paste in the new one.")) return;
    setBusy(true);
    try {
      const r = await call("POST", { action: "new_code" });
      setCode(r.code);
      setCopied(false);
      await load();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {}
  };

  const state = !me
    ? null
    : !me.hasCode
    ? { k: "none", t: "Not set up", d: "Create your access code, then install the copier in MT5." }
    : me.status === "blocked"
    ? { k: "bad", t: "Blocked", d: "This account can’t copy trades. Contact support." }
    : me.status === "paused"
    ? { k: "warn", t: "Paused", d: me.pauseReason || "New trades won’t be copied until this is resolved." }
    : !me.online
    ? { k: "warn", t: "Not connected", d: me.account ? `Last seen ${ago(me.account.seenAgo)}. Check MT5 is open and Algo Trading is on.` : "Install the copier in MT5 and paste in your access code." }
    : me.masterPaused
    ? { k: "warn", t: "Connected, copying paused", d: "Winners Circle has paused new trades. Open trades still follow ours." }
    : { k: "ok", t: "Connected", d: "Our next trade will be placed on your account automatically." };

  return (
    <section className="cp">
      {!SITE.copierUrl && (
        <p className="fx-notice">
          <b>In testing</b>
          <span>The WCU Copier is being tested on demo accounts. Only use it on a demo account for now.</span>
        </p>
      )}
      {err && (
        <p className="fx-notice">
          <b>Copier</b>
          <span>{err}</span>
        </p>
      )}

      <div className="cp-top">
        <div className={`cp-state fx-glass fx-hud ${state?.k || ""}`}>
          <span className="fx-eyebrow">Your copier</span>
          <div className="cp-big">
            <i aria-hidden="true" />
            {state ? state.t : "Loading…"}
          </div>
          {state && <p>{state.d}</p>}
        </div>

        <div className="cp-code fx-glass">
          <span className="fx-eyebrow">Access code</span>
          {code ? (
            <>
              <div className="cp-codebox">
                <code>{code}</code>
                <button type="button" className="btn-ghost" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
              </div>
              <p className="warn">Save it now. For your security it won’t be shown again.</p>
            </>
          ) : me?.hasCode ? (
            <p>
              Your code ends in <b className="mono">{me.codeHint}</b>. Lost it? Make a new one and paste it into the copier.
            </p>
          ) : (
            <p>The copier uses this code to link your MT5 account to Winners Circle. Never share it.</p>
          )}
          <button type="button" className={me?.hasCode ? "btn-ghost" : "btn"} onClick={makeCode} disabled={busy || !me}>
            {busy ? "Working…" : me?.hasCode ? "Make a new code" : "Create my access code"}
          </button>
        </div>
      </div>

      {me?.account && (
        <div className="cp-acct fx-glass">
          <div><span>MT5 account</span><b className="mono">{me.account.login || "–"}</b></div>
          <div><span>Broker server</span><b>{me.account.server || "–"}</b></div>
          <div><span>Balance</span><b>{money(me.account.balance, me.account.currency)}</b></div>
          <div><span>Equity</span><b>{money(me.account.equity, me.account.currency)}</b></div>
          <div><span>Risk per trade</span><b>{me.account.riskPct}%</b></div>
          <div><span>Last seen</span><b>{ago(me.account.seenAgo)}</b></div>
        </div>
      )}

      <div className="cp-trades fx-glass">
        <h3>Copied trades</h3>
        {me?.copies?.length ? (
          <div className="cp-scroll">
            <table>
              <thead>
                <tr><th>Opened</th><th>Symbol</th><th>Side</th><th>Lots</th><th>Open</th><th>Close</th><th>Result</th><th>Status</th></tr>
              </thead>
              <tbody>
                {me.copies.map((c) => (
                  <tr key={c.masterTicket}>
                    <td>{when(c.openedAt)}</td>
                    <td>{c.symbol || "–"}</td>
                    <td className={c.side === "BUY" ? "up" : "down"}>{c.side || "–"}</td>
                    <td>{c.volume ?? "–"}</td>
                    <td>{c.openPrice ?? "–"}</td>
                    <td>{c.closePrice ?? "–"}</td>
                    <td className={c.profit > 0 ? "up" : c.profit < 0 ? "down" : ""}>{c.profit === null ? "–" : money(c.profit, me.account?.currency)}</td>
                    <td>
                      <span className={`tag ${c.status}`}>{c.status}</span>
                      {c.reason && c.status !== "open" && <small>{c.reason}</small>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No copied trades yet. They’ll appear here as soon as the copier places one.</p>
        )}
      </div>

      <div className="cp-steps fx-glass">
        <h3>Set up the copier</h3>
        <ol>
          <li>
            Open MT5 on a computer or VPS and log in to your <b>hedging</b> account (demo for now).
          </li>
          <li>
            {SITE.copierUrl ? (
              <a href={SITE.copierUrl}>Download the WCU Copier</a>
            ) : (
              <span>Get the WCU Copier file (the download link appears here when testing ends)</span>
            )}{" "}
            and put it in MT5 under File → Open Data Folder → MQL5 → Experts.
          </li>
          <li>
            In MT5 go to Tools → Options → Expert Advisors, tick <b>Allow algorithmic trading</b> and <b>Allow WebRequest for listed URL</b>, and add{" "}
            <code>{SITE.siteUrl}</code>.
          </li>
          <li>Drag the WCU Copier onto any chart, paste in your access code, choose your risk per trade and press OK.</li>
          <li>Make sure <b>Algo Trading</b> is switched on at the top of MT5. This page shows Connected within a few seconds.</li>
        </ol>
        <p className="muted">
          Keep MT5 running during market hours: the phone app can’t run the copier. Questions? Email {SITE.supportEmail}.
        </p>
      </div>

      <style jsx>{`
        .cp {
          display: grid;
          gap: 16px;
          min-width: 0;
        }
        .cp > * {
          min-width: 0;
        }
        .cp-top {
          display: grid;
          grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
          gap: 16px;
        }
        @media (max-width: 820px) {
          .cp-top {
            grid-template-columns: 1fr;
          }
        }
        .cp-state,
        .cp-code,
        .cp-trades,
        .cp-steps {
          min-width: 0;
          display: grid;
          gap: 12px;
          align-content: start;
          padding: 22px;
        }
        .cp-big {
          display: flex;
          align-items: center;
          gap: 12px;
          font: 700 clamp(26px, 4vw, 36px) / 1.1 var(--display);
        }
        .cp-big i {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: var(--muted);
          flex: none;
        }
        .cp-state.ok .cp-big i {
          background: var(--gold);
          box-shadow: 0 0 0 4px var(--gold-soft), 0 0 18px var(--gold);
        }
        .cp-state.warn .cp-big i,
        .cp-state.bad .cp-big i {
          background: var(--loss);
          box-shadow: 0 0 0 4px rgba(224, 138, 111, 0.18);
        }
        .cp p {
          margin: 0;
          color: #d9d1bd;
          line-height: 1.6;
        }
        .cp .muted {
          color: var(--muted);
        }
        .cp-codebox {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }
        .cp-codebox code {
          font: 600 clamp(16px, 2.6vw, 20px) / 1 var(--mono);
          letter-spacing: 0.06em;
          color: var(--gold);
          padding: 12px 14px;
          border: 1px solid var(--gold-deep);
          background: rgba(8, 7, 5, 0.6);
          word-break: break-all;
        }
        .warn {
          color: var(--gold) !important;
          font-size: 14px;
        }
        .mono {
          font-family: var(--mono);
          color: var(--gold);
        }
        .cp-acct {
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
        }
        @media (max-width: 900px) {
          .cp-acct {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        .cp-acct div {
          display: grid;
          gap: 6px;
          padding: 16px;
          border-right: 1px solid var(--line);
          border-bottom: 1px solid var(--line);
          min-width: 0;
        }
        .cp-acct span {
          font: 500 11px/1 var(--mono);
          letter-spacing: 0.12em;
          text-transform: uppercase;
          color: var(--muted);
        }
        .cp-acct b {
          font: 600 18px/1.2 var(--display);
          overflow-wrap: anywhere;
        }
        h3 {
          margin: 0;
          font-size: 22px;
        }
        .cp-scroll {
          overflow-x: auto;
          min-width: 0;
          max-width: 100%;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 14px;
          min-width: 640px;
        }
        th {
          text-align: left;
          font: 500 11px/1 var(--mono);
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--muted);
          padding: 10px 8px;
          border-bottom: 1px solid var(--line);
        }
        td {
          padding: 10px 8px;
          border-bottom: 1px solid var(--line);
          font-variant-numeric: tabular-nums;
          vertical-align: top;
        }
        td small {
          display: block;
          margin-top: 4px;
          color: var(--muted);
          font-size: 12px;
          max-width: 220px;
        }
        .up {
          color: var(--gold);
        }
        .down {
          color: var(--loss);
        }
        .tag {
          font: 500 11px/1 var(--mono);
          letter-spacing: 0.08em;
          text-transform: uppercase;
          padding: 4px 6px;
          border: 1px solid var(--line-strong);
        }
        .tag.open {
          color: var(--gold);
          border-color: var(--gold-deep);
        }
        .tag.skipped,
        .tag.failed {
          color: var(--loss);
        }
        ol {
          margin: 0;
          padding-left: 20px;
          display: grid;
          gap: 10px;
          line-height: 1.6;
          color: #d9d1bd;
        }
        li::marker {
          color: var(--gold);
          font-family: var(--mono);
        }
        code {
          font-family: var(--mono);
          color: var(--gold);
          overflow-wrap: anywhere;
        }
        a {
          color: var(--gold);
        }
      `}</style>
    </section>
  );
}
