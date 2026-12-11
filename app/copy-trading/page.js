"use client";

import { useState } from "react";
import PageShell from "../../components/PageShell";
import { SITE } from "../../lib/site";

const STEPS = [
  {
    t: "Open an MT5 account with any broker",
    d: `Pick any broker that offers MetaTrader 5 and gold (XAUUSD), and fund it with at least $${SITE.minDepositUsd}. The money stays in your name, with your broker. We never hold it.`,
  },
  {
    t: "Create your Winners Circle account",
    d: "Sign up here and you get a private access code for the copier. Your members area shows your connection, every copied trade and your statements.",
  },
  {
    t: "Install the WCU Copier",
    d: "Add the WCU Copier to MetaTrader 5 on a computer or a VPS (a rented computer that stays on) and paste in your access code. The MT5 phone app can’t run it, so MT5 needs to stay open during market hours.",
  },
  {
    t: "Choose your risk",
    d: "Pick how much of your balance each trade can risk. Every trade we take is then placed on your account automatically, sized to your balance and that setting.",
  },
  {
    t: "Stay in control",
    d: "Watch every trade in MT5 and in your members area. Switch the copier off, close a trade or withdraw from your broker whenever you like. No permission needed.",
  },
];

export default function CopyTradingPage() {
  const [i, setI] = useState(0);
  const hasCopier = Boolean(SITE.copierUrl);
  const keep = (v) => (v * (100 - SITE.performanceFeePct)) / 100;

  return (
    <PageShell
      eyebrow="Copy trading"
      title="Our trades, on your account"
      intro="Keep your money with any MT5 broker you like. Install the WCU Copier once, and every trade we take is placed on your account automatically. We never ask for your password and never touch your money."
    >
      {!hasCopier && (
        <p className="fx-notice">
          <b>In testing</b>
          <span>
            The WCU Copier is being tested on demo accounts and isn’t open to clients yet. Join the waitlist and we’ll
            tell you as soon as it is.
          </span>
        </p>
      )}

      <div className="stepper fx-glass fx-hud">
        <ol className="rail" role="tablist" aria-label="Steps">
          {STEPS.map((s, k) => (
            <li key={s.t}>
              <button
                type="button"
                role="tab"
                aria-selected={k === i}
                className={k < i ? "done" : ""}
                onClick={() => setI(k)}
              >
                <span>{String(k + 1).padStart(2, "0")}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="slide" key={i}>
          <span className="big-n">{String(i + 1).padStart(2, "0")}</span>
          <div>
            <h2>{STEPS[i].t}</h2>
            <p>{STEPS[i].d}</p>
          </div>
        </div>
        <div className="ctrl">
          <button type="button" className="btn-ghost" disabled={i === 0} onClick={() => setI(i - 1)}>
            Back
          </button>
          {i < STEPS.length - 1 ? (
            <button type="button" className="btn" onClick={() => setI(i + 1)}>
              Next step
            </button>
          ) : hasCopier ? (
            <a className="btn" href={SITE.copierUrl}>
              Download the WCU Copier
            </a>
          ) : (
            <a className="btn" href="/waitlist">
              Join the waitlist
            </a>
          )}
        </div>
      </div>

      <div className="two">
        <div className="card fx-glass fx-tilt">
          <span className="fx-eyebrow">We can</span>
          <ul>
            <li>Take trades on our main MT5 account</li>
            <li>Send each trade to your copier with its stop loss and take profit</li>
            <li>Size every copied trade to your balance and chosen risk</li>
            <li>Pause copying for everyone when conditions aren’t clean</li>
          </ul>
        </div>
        <div className="card fx-glass fx-tilt">
          <span className="fx-eyebrow">We can’t</span>
          <ul>
            <li>See or use your MT5 password</li>
            <li>Deposit, withdraw or move your money</li>
            <li>Trade on your account once you switch the copier off</li>
            <li>Access your card, bank or other accounts</li>
          </ul>
        </div>
      </div>

      <div className="card fx-glass">
        <span className="fx-eyebrow">The fee</span>
        <h2 className="h">{SITE.performanceFeePct}% of new profit, worked out every {SITE.feePeriod}</h2>
        <p>
          At the end of each {SITE.feePeriod} the copier totals the profit our trades made on your account, and your
          members area shows a statement for {SITE.performanceFeePct}% of it. No new profit means no fee. A high-water
          mark means that after a losing {SITE.feePeriod} you pay nothing until your account is back above its previous
          peak. If a statement isn’t paid, copying pauses until it is.
        </p>
        <div className="ex" aria-label="Worked example">
          <div><span>Start of {SITE.feePeriod}</span><b>$500</b></div>
          <div><span>End of {SITE.feePeriod}</span><b>$560</b></div>
          <div><span>New profit</span><b>$60</b></div>
          <div><span>Fee ({SITE.performanceFeePct}%)</span><b>${(60 * SITE.performanceFeePct / 100).toFixed(2)}</b></div>
          <div><span>You keep</span><b className="gold">${(500 + keep(60)).toFixed(2)}</b></div>
        </div>
        <p className="fine">Example figures only, to show the maths. They are not a forecast.</p>
      </div>

      <div className="btn-row">
        {hasCopier ? (
          <a className="btn" href={SITE.copierUrl}>
            Download the WCU Copier
          </a>
        ) : (
          <a className="btn" href="/waitlist">
            Join the waitlist
          </a>
        )}
        <a className="btn-ghost" href="/simulator">
          See our real trades
        </a>
      </div>

      <p className="fx-notice">
        <b>Risk</b>
        <span>
          Copying our trades means copying our losses too. Forex and CFDs are high risk and you can lose the money you
          deposit. Only use money you can afford to lose. Prices differ between brokers, so your copied trades won’t
          match ours to the cent, and the copier only works while your MT5 is running.
        </span>
      </p>

      <style jsx>{`
        .stepper {
          display: grid;
          gap: 26px;
          padding: 24px;
        }
        .rail {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          grid-template-columns: repeat(${STEPS.length}, 1fr);
          gap: 8px;
        }
        .rail button {
          width: 100%;
          padding: 12px 0 0;
          text-align: left;
          background: transparent;
          border-top: 2px solid var(--line);
          border-radius: 0;
          color: var(--muted);
          font: 500 12px/1 var(--mono);
        }
        .rail button:hover {
          box-shadow: none;
          color: var(--fg);
        }
        .rail button.done {
          border-color: var(--gold-deep);
          color: var(--fg);
        }
        .rail button[aria-selected="true"] {
          border-color: var(--gold);
          color: var(--gold);
          box-shadow: 0 -6px 14px -8px var(--gold);
        }
        .slide {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          gap: 28px;
          align-items: center;
          min-height: 170px;
          animation: fx-rise 0.45s ease-out;
        }
        .slide h2 {
          margin: 0 0 10px;
          font-size: clamp(26px, 4vw, 38px);
        }
        .slide p {
          margin: 0;
          color: var(--muted);
          font-size: 17px;
          line-height: 1.65;
          max-width: 56ch;
        }
        .big-n {
          font: 700 clamp(72px, 13vw, 130px) / 0.9 var(--display);
          background: linear-gradient(180deg, var(--gold), rgba(230, 195, 106, 0.08));
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }
        @media (max-width: 560px) {
          .slide {
            grid-template-columns: 1fr;
            gap: 6px;
          }
        }
        .ctrl {
          display: flex;
          justify-content: flex-end;
          gap: 12px;
          flex-wrap: wrap;
        }
        .two {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
        }
        @media (max-width: 700px) {
          .two {
            grid-template-columns: 1fr;
          }
        }
        .card {
          display: grid;
          gap: 12px;
          align-content: start;
          padding: 24px;
        }
        .card ul {
          margin: 0;
          padding-left: 18px;
          display: grid;
          gap: 8px;
          line-height: 1.55;
        }
        .card li::marker {
          color: var(--gold);
        }
        .card p {
          margin: 0;
          color: #d9d1bd;
          line-height: 1.7;
          max-width: 70ch;
        }
        .h {
          margin: 0;
          font-size: clamp(24px, 3.5vw, 32px);
        }
        .ex {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          border: 1px solid var(--line);
        }
        .ex div {
          display: grid;
          gap: 8px;
          padding: 14px;
          border-right: 1px solid var(--line);
          background: rgba(8, 7, 5, 0.5);
        }
        .ex div:last-child {
          border-right: 0;
        }
        .ex span {
          font: 500 10px/1 var(--mono);
          letter-spacing: 0.12em;
          text-transform: uppercase;
          color: var(--muted);
        }
        .ex b {
          font: 600 22px/1 var(--display);
          font-variant-numeric: tabular-nums;
        }
        .ex .gold {
          color: var(--gold);
        }
        @media (max-width: 700px) {
          .ex {
            grid-template-columns: 1fr 1fr;
          }
          .ex div {
            border-bottom: 1px solid var(--line);
          }
        }
        .fine {
          font-size: 13px !important;
          color: var(--muted) !important;
        }
      `}</style>
    </PageShell>
  );
}
