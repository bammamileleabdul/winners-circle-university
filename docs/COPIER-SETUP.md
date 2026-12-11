# WCU Copier: setup and demo testing

How the pieces fit:

```
Your MT5 (WCU_Master)  ──posts open positions──▶  WCU server (website)  ◀──asks every second──  Client MT5 (WCU_Copier)
                                                        │
                                                Supabase database  ──▶  Members area: status, code, copied trades
```

The master program only reports what's open on your account. Each client's copier opens, adjusts
and closes trades on the client's own account. No one's password is ever needed.

Do everything below on **demo accounts** until the copier has passed the checklist at the end.

---

## 1. Supabase (the database and logins)

1. Go to supabase.com, sign up, and create a **New project**: name `winners-circle-university`, region **London**.
   Save the database password somewhere safe.
2. **Authentication → URL Configuration**: set **Site URL** to `https://winners-circle-university.vercel.app`.
3. **SQL Editor → New query**: paste everything in `supabase/migrations/20261211_copier.sql` and press **Run**.
   It should say "Success. No rows returned". Running it twice does no harm.
4. **Project Settings → API**: note the **Project URL** and the **anon public** key. These two are safe to share.
5. **Connect** (top of the dashboard) → **Transaction pooler**: copy the connection string (port 6543) and put your
   database password in place of `[YOUR-PASSWORD]`. This one is secret: don't paste it into chat.

## 2. Vercel settings

Vercel → the `winners-circle-university` project → **Settings → Environment Variables**. Tick
**Production** and **Preview** for each.

| Name | Value | Secret? |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL from step 1.4 (replace the old value) | No |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon public key from step 1.4 (replace the old value) | No |
| `DATABASE_URL` | Transaction pooler string from step 1.5 | **Yes** |
| `COPIER_MASTER_KEY` | A random password of 32+ letters and numbers, e.g. from a password manager | **Yes** |

Keep the master key: it also goes into the master program in step 4.

Check it worked: after the next deploy, open `https://winners-circle-university.vercel.app/api/env-check`.
Every `has…` value should say `true`. It never shows the values themselves.

## 3. Put the site live

The MT5 programs talk to the live address. Test versions are locked behind a Vercel login, which MT5 can't
get through, so the copier has to be live before it can be tested. While `copierUrl` in `lib/site.js` is
empty, the public pages say the copier is in testing and send people to the waitlist.

## 4. Master program (your account)

1. In MT5 on your **master demo account**: **File → Open Data Folder → MQL5 → Experts**. Copy in `mt5/WCU_Master.mq5`.
2. Open it in **MetaEditor** (F4) and press **Compile** (F7). It should finish with 0 errors.
3. **Tools → Options → Expert Advisors**: tick **Allow algorithmic trading** and **Allow WebRequest for listed URL**,
   and add `https://winners-circle-university.vercel.app`.
4. Drag **WCU_Master** onto any chart. In **Inputs**, paste the master key. Press OK and switch **Algo Trading** on.
5. The top-left of the chart should say **Connected**.

Inputs:
- **PauseNewCopies**: true stops clients opening new trades (closes and stop changes still copy).
- **OnlySymbols**: e.g. `XAUUSD` to send only gold. Empty sends everything.

## 5. Client copier (a second demo account)

Use a different MT5 demo account, ideally at a different broker, and make sure it's a **hedging** account.

1. On the website, sign up, open the **Members area → Your copier** and press **Create my access code**. Copy it.
2. Copy `mt5/WCU_Copier.mq5` into that terminal's **MQL5 → Experts**, compile it, and allow the WebRequest URL as above.
3. Drag **WCU_Copier** onto any chart, paste the access code, set **RiskPercent**, press OK, switch on **Algo Trading**.
4. The members area should show **Connected** within about 15 seconds.

Inputs:
- **RiskPercent**: how much of the balance each trade risks between entry and stop loss (default 2%).
- **MaxRiskAtMinLotPct**: on small balances the smallest lot can risk more than RiskPercent. The copier uses it only
  if that risk is at most this % (default 10%). Otherwise it skips the trade and says why.
- **MaxEntryDelaySec**: trades the master opened longer ago than this (default 60 s) aren't copied.
- **MaxPriceGapPctOfStop**: if price has already moved against the entry by more than this share of the stop
  distance (default 30%), the trade is skipped.
- **SymbolMap**: only if the copier can't find a symbol by itself, e.g. `XAUUSD=GOLD`.

## 6. Demo test checklist

Use small lots on the master and watch both terminals and the members area.

- [ ] Open a gold trade with a stop loss and take profit on the master. It appears on the client within ~2 seconds,
      with the same stop and target distances.
- [ ] The client's lot size matches the risk: e.g. 2% of $1,000 with a $5 stop on gold should be about 0.04 lots.
- [ ] Move the master's stop loss (e.g. to break-even). The client's follows.
- [ ] Close half the master position. Half the client's closes.
- [ ] Close the rest. The client's closes, and the members area shows it closed with the result.
- [ ] Set **PauseNewCopies** to true and open a trade: the client doesn't copy it. Close it: nothing happens on the client.
- [ ] Switch the client's Algo Trading off, open a master trade, wait over a minute, switch it back on: the trade is
      skipped as "too late", and the members area says so.
- [ ] Restart the client's MT5 with a copied trade open: after restarting, it still follows the master's close.
- [ ] Make a new access code: the copier shows "Unknown access code" until you paste the new one in.

If something goes wrong, send the lines from the MT5 **Experts** and **Journal** tabs and the text at the
top-left of the chart.

## Known limits (version 1.00)

- Client accounts must be **hedging** accounts. Netting accounts are refused.
- If the master adds to an existing position, only reductions are followed, not additions. Open a new position instead.
- MT5 must stay open (computer or VPS) for trades to copy. The phone app can't run it.
- Weekly statements and Whop charging come next. Fees aren't calculated yet.
