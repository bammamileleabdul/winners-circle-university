"use client";

import AceFan from "./AceFan";
import Crest from "./Crest";
import { SUIT_PATHS, FOIL, RED } from "../lib/cards";
import { SITE } from "../lib/site";
import { TRACK } from "../lib/track";

// The link-in-bio page for Instagram, TikTok, X and so on: one column of links styled as cards.
const LINKS = [
  { s: "s", t: "Free gold signals", d: `${TRACK.channel} on Telegram`, href: SITE.telegramUrl, ext: true },
  { s: "h", t: "See our real trades", d: `${TRACK.trades} public signals, every result replayed`, href: "/simulator" },
  { s: "d", t: "Learn to trade, free", d: "Eight missions in the Academy, Rookie to Winner", href: "/learn" },
  { s: "c", t: "Play blackjack", d: "Earn pips and see why the house always wins", href: "/learn#blackjack" },
  { s: "s", t: "How copying works", d: "Any MT5 broker, and your money stays yours", href: "/copy-trading" },
  { s: "h", t: "Our website", d: SITE.siteUrl.replace(/^https?:\/\//, ""), href: "/" },
];

const SOCIAL_NAMES = { instagram: "Instagram", tiktok: "TikTok", x: "X", youtube: "YouTube" };

function Suit({ s }) {
  const c = RED[s] ? FOIL.red : FOIL.gold;
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="ln-suit">
      <defs>
        <linearGradient id={`ln-${s}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c[0]} />
          <stop offset=".45" stopColor={c[1]} />
          <stop offset="1" stopColor={c[2]} />
        </linearGradient>
      </defs>
      {SUIT_PATHS[s].map((d) => (
        <path key={d} d={d} fill={`url(#ln-${s})`} />
      ))}
    </svg>
  );
}

export default function LinksPage() {
  const socials = Object.entries(SITE.socials || {}).filter(([, url]) => url);
  const copierOpen = Boolean(SITE.copierUrl);

  return (
    <main className="ln">
      <div className="ln-head">
        <div className="fx-crest-host ln-crest">
          <AceFan />
          <Crest size={190} />
        </div>
        <h1>Winners Circle University</h1>
        <p>Disciplined gold trading. Learn it free, check every trade, and copy it to your own account.</p>
      </div>

      <nav className="ln-list" aria-label="Links">
        <a className="ln-link ln-main" href={copierOpen ? "/get-started" : "/waitlist"}>
          <span className="ln-ace" aria-hidden="true">A</span>
          <span className="ln-text">
            <b>{copierOpen ? "Start copying our trades" : "Join the copier waitlist"}</b>
            <small>{copierOpen ? "Any broker, from $" + SITE.minDepositUsd : "Be first in when the WCU Copier opens"}</small>
          </span>
          <Chevron />
        </a>
        {LINKS.map((l) => (
          <a
            key={l.t}
            className="ln-link"
            href={l.href}
            {...(l.ext ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            <Suit s={l.s} />
            <span className="ln-text">
              <b>{l.t}</b>
              <small>{l.d}</small>
            </span>
            <Chevron />
          </a>
        ))}
      </nav>

      {socials.length > 0 && (
        <div className="ln-socials">
          {socials.map(([k, url]) => (
            <a key={k} href={url} target="_blank" rel="noopener noreferrer">
              {SOCIAL_NAMES[k] || k}
            </a>
          ))}
        </div>
      )}

      <style jsx>{`
        .ln {
          width: min(100%, 520px);
          margin: 0 auto;
          padding: 40px 16px 56px;
          display: grid;
          gap: 26px;
        }
        .ln-head {
          display: grid;
          justify-items: center;
          gap: 12px;
          text-align: center;
          padding-top: 34px;
        }
        .ln-crest {
          margin-bottom: 8px;
        }
        h1 {
          margin: 0;
          font: 700 clamp(26px, 7vw, 32px) / 1.1 var(--display);
          letter-spacing: 0.01em;
        }
        .ln-head p {
          margin: 0;
          max-width: 36ch;
          color: #cfc6b1;
          line-height: 1.55;
        }
        .ln-list {
          display: grid;
          gap: 12px;
        }
        .ln-link {
          display: grid;
          grid-template-columns: 38px minmax(0, 1fr) 18px;
          align-items: center;
          gap: 14px;
          min-height: 72px;
          padding: 12px 16px;
          border: 1px solid var(--line-strong);
          border-radius: 12px;
          background: linear-gradient(135deg, rgba(26, 22, 15, 0.92), rgba(10, 9, 7, 0.92));
          box-shadow: inset 0 0 0 4px rgba(8, 7, 5, 0.6), inset 0 0 0 5px rgba(230, 195, 106, 0.12);
          color: var(--fg);
          text-decoration: none;
          transition: border-color 0.2s, background 0.2s, transform 0.15s;
        }
        .ln-link:hover {
          border-color: var(--gold);
        }
        .ln-link:active {
          transform: scale(0.985);
        }
        .ln-link :global(.ln-suit) {
          width: 30px;
          height: 30px;
          justify-self: center;
        }
        .ln-text {
          display: grid;
          gap: 3px;
          min-width: 0;
        }
        .ln-text b {
          font: 600 18px/1.2 var(--display);
        }
        .ln-text small {
          color: var(--muted);
          font-size: 13px;
          line-height: 1.35;
          overflow-wrap: anywhere;
        }
        .ln-main {
          border-color: var(--gold);
          background: linear-gradient(135deg, var(--gold-hi), var(--gold) 45%, var(--gold-deep));
          box-shadow: 0 10px 30px rgba(230, 195, 106, 0.22);
          color: #0b0a07;
        }
        .ln-main .ln-text small {
          color: rgba(11, 10, 7, 0.72);
        }
        .ln-main .ln-text b,
        .ln-main .ln-text small {
          text-shadow: none;
        }
        .ln-ace {
          justify-self: center;
          font: italic 700 30px/1 var(--display);
        }
        .ln-socials {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 10px;
        }
        .ln-socials a {
          padding: 10px 14px;
          border: 1px solid var(--line-strong);
          border-radius: 999px;
          font: 500 12px/1 var(--mono);
          letter-spacing: 0.12em;
          text-transform: uppercase;
          color: var(--gold);
          text-decoration: none;
          background: rgba(8, 7, 5, 0.7);
        }
        .ln-socials a:hover {
          border-color: var(--gold);
        }
      `}</style>
    </main>
  );
}

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.6 }}>
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}
