//+------------------------------------------------------------------+
//| WCU_Copier.mq5                                                   |
//| Runs on a client's MT5 account. Asks the WCU server every second |
//| which positions the Winners Circle master has open, and mirrors  |
//| them here: opens new ones, follows stop loss / take profit       |
//| changes and partial closes, and closes when the master closes.   |
//| Needs a hedging account and the client's access code.           |
//+------------------------------------------------------------------+
#property copyright   "Winners Circle University"
#property version     "1.00"
#property description "Copies Winners Circle trades onto this account. Paste in the access code from your members area."

#include <Trade\Trade.mqh>

input string AccessCode           = "";    // Access code from your members area
input double RiskPercent          = 2.0;   // Risk per trade, % of balance
input double MaxRiskAtMinLotPct   = 10.0;  // Allow the smallest lot only if it risks no more than this %
input int    MaxEntryDelaySec     = 60;    // Don't open a trade the master opened longer ago than this
input double MaxPriceGapPctOfStop = 30.0;  // Skip if price has moved against us by more than this % of the stop
input string SymbolMap            = "";    // Optional, e.g. XAUUSD=GOLD;EURUSD=EURUSD.r
input string ServerUrl            = "https://winners-circle-university.vercel.app"; // Website address (no / at the end)

#define WCU_MAGIC    770077
#define WCU_VERSION  "1.00"
#define REPORT_MS    10000
#define MAX_COPIES   300

struct MasterPos
  {
   ulong  ticket;
   string symbol;
   string base;
   int    side;      // 0 buy, 1 sell
   double volume;
   double price;
   double sl;
   double tp;
   long   time;      // when the master opened it, UTC seconds (server clock)
  };

struct CopyRec
  {
   ulong  master;      // master position ticket
   ulong  client;      // this account's position ticket (0 if never opened)
   string status;      // open, closed, skipped, failed
   string reason;
   string symbol;
   int    side;
   double masterVol;   // master volume when we last matched it (for partial closes)
   double volume;
   double openPrice;
   double closePrice;
   double profit;
   long   openedAt;
   long   closedAt;
   bool   dirty;       // changed since the last report
   bool   needProfit;  // closed, but the closing deal wasn't in history yet
   ulong  nextModifyMs;
  };

MasterPos g_master[];
CopyRec   g_copies[];
CTrade    trade;

bool   g_active   = false;  // server says new trades may open
string g_reason   = "Starting";
long   g_seq      = -1;
int    g_pollMs   = 1000;
long   g_now      = 0;      // server time from the last poll, UTC seconds
double g_mbal     = 0;      // master balance, for trades without a stop loss
ulong  g_lastPoll = 0;
ulong  g_lastReport = 0;
int    g_fails    = 0;
bool   g_hedging  = true;
string g_stateFile;

//+------------------------------------------------------------------+
int OnInit()
  {
   if(StringLen(AccessCode) < 10)
     {
      Alert("WCU Copier: paste the access code from your members area into the inputs.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   if(RiskPercent <= 0 || RiskPercent > 20)
     {
      Alert("WCU Copier: risk per trade must be between 0.1% and 20%.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   g_hedging = ((ENUM_ACCOUNT_MARGIN_MODE)AccountInfoInteger(ACCOUNT_MARGIN_MODE) == ACCOUNT_MARGIN_MODE_RETAIL_HEDGING);
   trade.SetExpertMagicNumber(WCU_MAGIC);
   trade.SetDeviationInPoints(50);
   trade.SetAsyncMode(false);
   g_stateFile = "WCU_Copier_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + ".txt";
   LoadState();
   AdoptOpenPositions();
   for(int i = 0; i < ArraySize(g_copies); i++)
      g_copies[i].dirty = true;   // send everything once after a restart
   EventSetMillisecondTimer(250);
   ShowStatus();
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   SaveState();
   Comment("");
  }

void OnTimer()
  {
   ulong t = GetTickCount64();
   if(t - g_lastPoll >= (ulong)g_pollMs)
     {
      g_lastPoll = t;
      if(Poll())
         Sync();
     }
   if(t - g_lastReport >= REPORT_MS)
     {
      g_lastReport = t;
      Report();
     }
   ShowStatus();
  }

//+------------------------------------------------------------------+
//| Talking to the server                                            |
//+------------------------------------------------------------------+
int Http(const string method, const string path, const string body, string &response)
  {
   char   data[], result[];
   string resHeaders;
   string headers = "Authorization: Bearer " + AccessCode + "\r\n";
   if(body != "")
     {
      int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
      ArrayResize(data, len - 1);   // drop the terminating zero
      headers += "Content-Type: application/json\r\n";
     }
   ResetLastError();
   int code = WebRequest(method, ServerUrl + path, headers, 3000, data, result, resHeaders);
   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4014)
         response = "Add " + ServerUrl + " under Tools > Options > Expert Advisors > Allow WebRequest";
      else
         response = "No connection to Winners Circle (error " + IntegerToString(err) + ")";
      return(-1);
     }
   response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return(code);
  }

// Reads the server's list of master positions. Returns false if it couldn't, and then nothing is changed.
bool Poll()
  {
   string body;
   int code = Http("GET", "/api/copier/feed?format=txt", "", body);
   if(code != 200)
     {
      g_fails++;
      g_active = false;
      if(code == -1)
         g_reason = body;
      else
         if(StringFind(body, "ERR;") == 0)
            g_reason = StringSubstr(body, 4);
         else
            g_reason = "Server error " + IntegerToString(code);
      StringTrimRight(g_reason);
      return(false);
     }
   string lines[];
   int n = StringSplit(body, '\n', lines);
   if(n < 1 || StringFind(lines[0], "OK;") != 0)
     {
      g_fails++;
      g_reason = "Unexpected answer from the server";
      return(false);
     }
   // Header: OK;active=1;reason=;seq=12;poll=1000;now=...;mage=0;mbal=10000
   bool   active = false;
   string reason = "";
   string kv[];
   int k = StringSplit(lines[0], ';', kv);
   for(int i = 1; i < k; i++)
     {
      int eq = StringFind(kv[i], "=");
      if(eq < 0)
         continue;
      string key = StringSubstr(kv[i], 0, eq);
      string val = StringSubstr(kv[i], eq + 1);
      StringTrimRight(val);
      if(key == "active")
         active = (val == "1");
      else if(key == "reason")
         reason = val;
      else if(key == "seq")
         g_seq = StringToInteger(val);
      else if(key == "poll")
         g_pollMs = (int)MathMax(500, MathMin(10000, StringToInteger(val)));
      else if(key == "now")
         g_now = StringToInteger(val);
      else if(key == "mbal")
         g_mbal = StringToDouble(val);
     }
   ArrayResize(g_master, 0);
   int count = 0;
   for(int i = 1; i < n; i++)
     {
      string line = lines[i];
      StringTrimRight(line);
      if(StringLen(line) < 3)
         continue;
      string f[];
      if(StringSplit(line, ';', f) != 10 || f[0] != "P")
         continue;
      ArrayResize(g_master, count + 1);
      g_master[count].ticket = (ulong)StringToInteger(f[1]);
      g_master[count].symbol = f[2];
      g_master[count].base   = f[3];
      g_master[count].side   = (f[4] == "BUY") ? 0 : 1;
      g_master[count].volume = StringToDouble(f[5]);
      g_master[count].price  = StringToDouble(f[6]);
      g_master[count].sl     = StringToDouble(f[7]);
      g_master[count].tp     = StringToDouble(f[8]);
      g_master[count].time   = StringToInteger(f[9]);
      count++;
     }
   g_fails  = 0;
   g_active = active;
   g_reason = reason;
   if(!g_hedging)
     {
      g_active = false;
      g_reason = "This is a netting account. Open a hedging MT5 account to copy.";
     }
   else if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
     {
      g_active = false;
      g_reason = "Turn on Algo Trading (button at the top of MT5) and allow it for this program";
     }
   return(true);
  }

void Report()
  {
   string copies = "";
   int sent[];
   int ns = 0;
   for(int i = 0; i < ArraySize(g_copies) && ns < 50; i++)
     {
      if(g_copies[i].needProfit)
         FillCloseDetails(i);
      if(!g_copies[i].dirty)
         continue;
      if(ns > 0)
         copies += ",";
      copies += CopyJson(i);
      ArrayResize(sent, ns + 1);
      sent[ns++] = i;
     }
   string json = "{\"account\":{" +
                 "\"login\":" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) +
                 ",\"server\":\"" + JsonEscape(AccountInfoString(ACCOUNT_SERVER)) + "\"" +
                 ",\"currency\":\"" + AccountInfoString(ACCOUNT_CURRENCY) + "\"" +
                 ",\"balance\":" + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) +
                 ",\"equity\":" + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2) +
                 ",\"risk_pct\":" + DoubleToString(RiskPercent, 2) +
                 ",\"ea_version\":\"" + WCU_VERSION + "\"}" +
                 ",\"copies\":[" + copies + "]}";
   string answer;
   if(Http("POST", "/api/copier/report", json, answer) == 200)
      for(int j = 0; j < ns; j++)
         g_copies[sent[j]].dirty = false;
  }

string CopyJson(const int i)
  {
   string s = "{\"master_ticket\":" + IntegerToString((long)g_copies[i].master) +
              ",\"status\":\"" + g_copies[i].status + "\"" +
              ",\"reason\":\"" + JsonEscape(g_copies[i].reason) + "\"" +
              ",\"symbol\":\"" + JsonEscape(g_copies[i].symbol) + "\"" +
              ",\"side\":\"" + (g_copies[i].side == 0 ? "BUY" : "SELL") + "\"";
   if(g_copies[i].client > 0)
      s += ",\"client_ticket\":" + IntegerToString((long)g_copies[i].client);
   if(g_copies[i].volume > 0)
      s += ",\"volume\":" + DoubleToString(g_copies[i].volume, 2);
   if(g_copies[i].openPrice > 0)
      s += ",\"open_price\":" + DoubleToString(g_copies[i].openPrice, 5);
   if(g_copies[i].openedAt > 0)
      s += ",\"opened_at\":" + IntegerToString(g_copies[i].openedAt);
   if(g_copies[i].status == "closed")
     {
      if(g_copies[i].closePrice > 0)
         s += ",\"close_price\":" + DoubleToString(g_copies[i].closePrice, 5);
      if(!g_copies[i].needProfit)
         s += ",\"profit\":" + DoubleToString(g_copies[i].profit, 2);
      if(g_copies[i].closedAt > 0)
         s += ",\"closed_at\":" + IntegerToString(g_copies[i].closedAt);
     }
   return(s + "}");
  }

string JsonEscape(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   return(s);
  }

//+------------------------------------------------------------------+
//| Mirroring the master                                             |
//+------------------------------------------------------------------+
void Sync()
  {
   // 1. Every master position: open it here, or keep our copy matched to it
   for(int m = 0; m < ArraySize(g_master); m++)
     {
      int i = FindCopy(g_master[m].ticket);
      if(i < 0)
        {
         if(g_active)
            OpenCopy(m);
         continue;
        }
      if(g_copies[i].status != "open")
         continue;
      if(!PositionSelectByTicket(g_copies[i].client))
        {
         // Gone here first: hit its stop or target, or the client closed it
         MarkClosed(i, "Closed on this account");
         continue;
        }
      FollowStops(i, m);
      FollowPartialClose(i, m);
     }
   // 2. Every open copy whose master position has gone: close it
   for(int i = 0; i < ArraySize(g_copies); i++)
     {
      if(g_copies[i].status != "open" || InMaster(g_copies[i].master))
         continue;
      if(PositionSelectByTicket(g_copies[i].client))
        {
         ulong now = GetTickCount64();
         if(now < g_copies[i].nextModifyMs)
            continue;
         if(!trade.PositionClose(g_copies[i].client))
           {
            // e.g. market closed: keep it as open and retry (every second if temporary, else every 10 s)
            g_copies[i].nextModifyMs = now + (IsTransient(trade.ResultRetcode()) ? 1000 : 10000);
            g_copies[i].reason = "Couldn't close yet: " + trade.ResultRetcodeDescription();
            g_copies[i].dirty = true;
            continue;
           }
         if(PositionSelectByTicket(g_copies[i].client))
            continue;   // only part closed: finish on the next pass
        }
      MarkClosed(i, "Master closed");
     }
  }

void OpenCopy(const int m)
  {
   long age = g_now - g_master[m].time;
   if(age > MaxEntryDelaySec)
     {
      AddCopy(g_master[m], "skipped", "Too late to enter (" + IntegerToString(age) + "s after the master)");
      return;
     }
   string sym = ResolveSymbol(g_master[m].symbol, g_master[m].base);
   if(sym == "")
     {
      AddCopy(g_master[m], "skipped", "No matching symbol for " + g_master[m].symbol + " at this broker. Set SymbolMap.");
      return;
     }
   MqlTick tick;
   if(!SymbolInfoTick(sym, tick) || tick.bid <= 0)
      return;   // no price yet: try again next second
   int    digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   double entry  = (g_master[m].side == 0) ? tick.ask : tick.bid;
   double stop   = (g_master[m].sl > 0) ? MathAbs(g_master[m].price - g_master[m].sl) : 0;
   double target = (g_master[m].tp > 0) ? MathAbs(g_master[m].tp - g_master[m].price) : 0;
   double gap    = (g_master[m].side == 0) ? entry - g_master[m].price : g_master[m].price - entry;   // positive = worse than the master
   if(stop > 0 && gap > stop * MaxPriceGapPctOfStop / 100.0)
     {
      AddCopy(g_master[m], "skipped", "Price moved too far from the master's entry");
      return;
     }
   // Same stop and target distances as the master, measured from our own entry
   double sl = 0, tp = 0;
   if(stop > 0)
      sl = NormalizeDouble(g_master[m].side == 0 ? entry - stop : entry + stop, digits);
   if(target > 0)
      tp = NormalizeDouble(g_master[m].side == 0 ? entry + target : entry - target, digits);

   string why = "";
   double lots = CalcLots(sym, g_master[m].side, entry, sl, g_master[m].volume, why);
   if(lots <= 0)
     {
      AddCopy(g_master[m], "skipped", why);
      return;
     }
   trade.SetTypeFillingBySymbol(sym);
   string comment = "WCU#" + IntegerToString((long)g_master[m].ticket);
   bool ok = (g_master[m].side == 0) ? trade.Buy(lots, sym, 0, sl, tp, comment) : trade.Sell(lots, sym, 0, sl, tp, comment);
   uint rc = trade.ResultRetcode();
   if(!ok && rc == TRADE_RETCODE_INVALID_STOPS)
     {
      // Stops too close for this broker: open without them, then set them on the next pass
      ok = (g_master[m].side == 0) ? trade.Buy(lots, sym, 0, 0, 0, comment) : trade.Sell(lots, sym, 0, 0, 0, comment);
      rc = trade.ResultRetcode();
     }
   if(!ok || (rc != TRADE_RETCODE_DONE && rc != TRADE_RETCODE_PLACED && rc != TRADE_RETCODE_DONE_PARTIAL))
     {
      if(IsTransient(rc))
         return;   // requote, no prices, busy: try again next second while the entry window lasts
      AddCopy(g_master[m], "failed", "Order refused: " + trade.ResultRetcodeDescription());
      return;
     }
   ulong position = PositionFromDeal(trade.ResultDeal());
   if(position == 0)
      position = trade.ResultOrder();   // on hedging accounts the position ticket is the opening order's
   int i = AddCopy(g_master[m], "open", "");
   g_copies[i].client    = position;
   g_copies[i].symbol    = sym;
   g_copies[i].volume    = trade.ResultVolume() > 0 ? trade.ResultVolume() : lots;
   g_copies[i].openPrice = trade.ResultPrice() > 0 ? trade.ResultPrice() : entry;
   g_copies[i].openedAt  = g_now;
   SaveState();
  }

// Lot size: risk RiskPercent of the balance between entry and stop loss.
// Without a stop loss, scale the master's lot by balance instead.
double CalcLots(const string sym, const int side, const double entry, const double sl, const double masterVol, string &why)
  {
   double balance = AccountInfoDouble(ACCOUNT_BALANCE);
   double vmin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double vmax = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   if(balance <= 0 || vmin <= 0 || step <= 0)
     {
      why = "Account or symbol details unavailable";
      return(0);
     }
   ENUM_ORDER_TYPE type = (side == 0) ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   double lots = 0, lossPerLot = 0;
   if(sl > 0)
     {
      double pl = 0;
      if(!OrderCalcProfit(type, sym, 1.0, entry, sl, pl) || pl >= 0)
        {
         why = "Couldn't work out the risk for " + sym;
         return(0);
        }
      lossPerLot = -pl;
      lots = balance * RiskPercent / 100.0 / lossPerLot;
     }
   else
     {
      if(g_mbal <= 0)
        {
         why = "Master trade has no stop loss and no balance to scale from";
         return(0);
        }
      lots = masterVol * balance / g_mbal;
     }
   lots = MathFloor(lots / step + 1e-7) * step;
   if(lots < vmin)
     {
      if(sl > 0)
        {
         double riskAtMin = lossPerLot * vmin / balance * 100.0;
         if(riskAtMin > MaxRiskAtMinLotPct)
           {
            why = StringFormat("Balance too small: the smallest lot would risk %.1f%%", riskAtMin);
            return(0);
           }
        }
      lots = vmin;
     }
   if(lots > vmax)
      lots = vmax;
   double margin = 0;
   if(OrderCalcMargin(type, sym, lots, entry, margin) && margin > AccountInfoDouble(ACCOUNT_MARGIN_FREE) * 0.9)
     {
      why = "Not enough free margin";
      return(0);
     }
   return(NormalizeDouble(lots, VolumeDigits(step)));
  }

// Keep our stop loss and take profit the same distance from our entry as the master's are from theirs
void FollowStops(const int i, const int m)
  {
   ulong now = GetTickCount64();
   if(now < g_copies[i].nextModifyMs)
      return;
   string sym    = PositionGetString(POSITION_SYMBOL);
   int    digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   double point  = SymbolInfoDouble(sym, SYMBOL_POINT);
   double open   = PositionGetDouble(POSITION_PRICE_OPEN);
   double wantSl = (g_master[m].sl > 0) ? NormalizeDouble(open + (g_master[m].sl - g_master[m].price), digits) : 0;
   double wantTp = (g_master[m].tp > 0) ? NormalizeDouble(open + (g_master[m].tp - g_master[m].price), digits) : 0;
   double curSl  = PositionGetDouble(POSITION_SL);
   double curTp  = PositionGetDouble(POSITION_TP);
   if(MathAbs(wantSl - curSl) <= 2 * point && MathAbs(wantTp - curTp) <= 2 * point)
      return;
   if(!trade.PositionModify(g_copies[i].client, wantSl, wantTp))
      g_copies[i].nextModifyMs = now + 10000;   // e.g. too close to price: retry in 10 s, not every second
  }

// The master closed part of its position: close the same share of ours
void FollowPartialClose(const int i, const int m)
  {
   double was = g_copies[i].masterVol;
   double now = g_master[m].volume;
   if(was <= 0 || now >= was - 1e-9)
      return;
   string sym  = PositionGetString(POSITION_SYMBOL);
   double cur  = PositionGetDouble(POSITION_VOLUME);
   double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   double vmin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double keep = cur * now / was;
   double cut  = MathFloor((cur - keep) / step + 1e-7) * step;
   cut = NormalizeDouble(cut, VolumeDigits(step));
   if(cut >= vmin && cur - cut >= vmin - 1e-9)
     {
      if(!trade.PositionClosePartial(g_copies[i].client, cut) && IsTransient(trade.ResultRetcode()))
         return;   // try again next second
      g_copies[i].volume = cur - cut;
     }
   // Too small to split at this broker: keep the whole position until the master closes the rest
   g_copies[i].masterVol = now;
   g_copies[i].dirty = true;
   SaveState();
  }

void MarkClosed(const int i, const string why)
  {
   g_copies[i].status   = "closed";
   g_copies[i].reason   = why;
   g_copies[i].closedAt = g_now;
   g_copies[i].dirty    = true;
   FillCloseDetails(i);
   SaveState();
  }

// Net result from the account history: profit + swap + commission + fees, and the closing price
void FillCloseDetails(const int i)
  {
   g_copies[i].needProfit = true;
   if(g_copies[i].client == 0 || !HistorySelectByPosition(g_copies[i].client))
      return;
   double total = 0, closePrice = 0;
   bool   closed = false;
   int    deals = HistoryDealsTotal();
   for(int d = 0; d < deals; d++)
     {
      ulong deal = HistoryDealGetTicket(d);
      if(deal == 0)
         continue;
      total += HistoryDealGetDouble(deal, DEAL_PROFIT) + HistoryDealGetDouble(deal, DEAL_SWAP) +
               HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE);
      ENUM_DEAL_ENTRY entry = (ENUM_DEAL_ENTRY)HistoryDealGetInteger(deal, DEAL_ENTRY);
      if(entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY)
        {
         closePrice = HistoryDealGetDouble(deal, DEAL_PRICE);
         closed = true;
        }
     }
   if(!closed || PositionSelectByTicket(g_copies[i].client))
      return;   // still open, or the closing deal hasn't reached history yet
   g_copies[i].profit     = total;
   g_copies[i].closePrice = closePrice;
   g_copies[i].needProfit = false;
   g_copies[i].dirty      = true;
  }

//+------------------------------------------------------------------+
//| Helpers                                                          |
//+------------------------------------------------------------------+
int FindCopy(const ulong master)
  {
   for(int i = 0; i < ArraySize(g_copies); i++)
      if(g_copies[i].master == master)
         return(i);
   return(-1);
  }

bool InMaster(const ulong master)
  {
   for(int m = 0; m < ArraySize(g_master); m++)
      if(g_master[m].ticket == master)
         return(true);
   return(false);
  }

int AddCopy(const MasterPos &p, const string status, const string reason)
  {
   int i = FindCopy(p.ticket);
   if(i < 0)
     {
      i = ArraySize(g_copies);
      ArrayResize(g_copies, i + 1);
      g_copies[i].master       = p.ticket;
      g_copies[i].client       = 0;
      g_copies[i].volume       = 0;
      g_copies[i].openPrice    = 0;
      g_copies[i].closePrice   = 0;
      g_copies[i].profit       = 0;
      g_copies[i].openedAt     = 0;
      g_copies[i].closedAt     = 0;
      g_copies[i].needProfit   = false;
      g_copies[i].nextModifyMs = 0;
     }
   g_copies[i].status    = status;
   g_copies[i].reason    = reason;
   g_copies[i].symbol    = p.symbol;
   g_copies[i].side      = p.side;
   g_copies[i].masterVol = p.volume;
   g_copies[i].dirty     = true;
   if(status != "open")
      SaveState();
   return(i);
  }

ulong PositionFromDeal(const ulong deal)
  {
   if(deal == 0 || !HistoryDealSelect(deal))
      return(0);
   return((ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID));
  }

// Requotes, missing prices, timeouts and the like: worth trying again a second later
bool IsTransient(const uint rc)
  {
   return(rc == TRADE_RETCODE_REQUOTE || rc == TRADE_RETCODE_PRICE_CHANGED || rc == TRADE_RETCODE_PRICE_OFF ||
          rc == TRADE_RETCODE_TIMEOUT || rc == TRADE_RETCODE_CONNECTION || rc == TRADE_RETCODE_TOO_MANY_REQUESTS ||
          rc == TRADE_RETCODE_LOCKED || rc == TRADE_RETCODE_FROZEN || rc == 0);
  }

int VolumeDigits(const double step)
  {
   int d = 0;
   double s = step;
   while(s < 1.0 - 1e-9 && d < 8)
     {
      s *= 10.0;
      d++;
     }
   return(d);
  }

// Find this broker's name for the master's symbol: SymbolMap first, then the same name,
// then any symbol with the same currencies (XAUUSD = GOLD, XAUUSDm, XAUUSD.r…)
string ResolveSymbol(const string name, const string base)
  {
   bool custom = false;
   if(SymbolMap != "")
     {
      string pairs[];
      int n = StringSplit(SymbolMap, ';', pairs);
      for(int i = 0; i < n; i++)
        {
         string kv[];
         if(StringSplit(pairs[i], '=', kv) != 2)
            continue;
         string from = kv[0], to = kv[1];
         StringTrimLeft(from);
         StringTrimRight(from);
         StringTrimLeft(to);
         StringTrimRight(to);
         if((from == name || from == base) && SymbolExist(to, custom))
           {
            SymbolSelect(to, true);
            return(to);
           }
        }
     }
   if(SymbolExist(name, custom) && Tradeable(name))
     {
      SymbolSelect(name, true);
      return(name);
     }
   string best = "";
   int total = SymbolsTotal(false);
   for(int i = 0; i < total; i++)
     {
      string s = SymbolName(i, false);
      bool same = (base != "" &&
                   SymbolInfoString(s, SYMBOL_CURRENCY_BASE) + SymbolInfoString(s, SYMBOL_CURRENCY_PROFIT) == base) ||
                  StringFind(s, base != "" ? base : name) == 0;
      if(!same || !Tradeable(s))
         continue;
      if(best == "" || StringLen(s) < StringLen(best))
         best = s;
     }
   if(best != "")
      SymbolSelect(best, true);
   return(best);
  }

bool Tradeable(const string sym)
  {
   return((ENUM_SYMBOL_TRADE_MODE)SymbolInfoInteger(sym, SYMBOL_TRADE_MODE) == SYMBOL_TRADE_MODE_FULL);
  }

//+------------------------------------------------------------------+
//| Remembering copies across restarts                               |
//+------------------------------------------------------------------+
void SaveState()
  {
   // Keep the newest MAX_COPIES entries
   int n = ArraySize(g_copies);
   int from = MathMax(0, n - MAX_COPIES);
   int h = FileOpen(g_stateFile, FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return;
   for(int i = from; i < n; i++)
     {
      string reason = g_copies[i].reason;
      StringReplace(reason, "|", "/");
      if(reason == "")
         reason = "-";
      FileWriteString(h, IntegerToString((long)g_copies[i].master) + "|" + IntegerToString((long)g_copies[i].client) + "|" +
                      g_copies[i].status + "|" + g_copies[i].symbol + "|" + IntegerToString(g_copies[i].side) + "|" +
                      DoubleToString(g_copies[i].masterVol, 2) + "|" + DoubleToString(g_copies[i].volume, 2) + "|" +
                      DoubleToString(g_copies[i].openPrice, 5) + "|" + IntegerToString(g_copies[i].openedAt) + "|" +
                      IntegerToString(g_copies[i].closedAt) + "|" + reason + "\r\n");
     }
   FileClose(h);
  }

void LoadState()
  {
   ArrayResize(g_copies, 0);
   int h = FileOpen(g_stateFile, FILE_READ | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE)
      return;
   while(!FileIsEnding(h))
     {
      string line = FileReadString(h);
      string f[];
      if(StringSplit(line, '|', f) != 11)
         continue;
      int i = ArraySize(g_copies);
      ArrayResize(g_copies, i + 1);
      g_copies[i].master       = (ulong)StringToInteger(f[0]);
      g_copies[i].client       = (ulong)StringToInteger(f[1]);
      g_copies[i].status       = f[2];
      g_copies[i].symbol       = f[3];
      g_copies[i].side         = (int)StringToInteger(f[4]);
      g_copies[i].masterVol    = StringToDouble(f[5]);
      g_copies[i].volume       = StringToDouble(f[6]);
      g_copies[i].openPrice    = StringToDouble(f[7]);
      g_copies[i].openedAt     = StringToInteger(f[8]);
      g_copies[i].closedAt     = StringToInteger(f[9]);
      g_copies[i].reason       = (f[10] == "-") ? "" : f[10];
      g_copies[i].closePrice   = 0;
      g_copies[i].profit       = 0;
      g_copies[i].needProfit   = (f[2] == "closed");
      g_copies[i].nextModifyMs = 0;
      g_copies[i].dirty        = false;
     }
   FileClose(h);
  }

// Positions this program opened (magic number + "WCU#<master ticket>" comment) that aren't in the
// saved list, e.g. after reinstalling MT5: take them back under management.
void AdoptOpenPositions()
  {
   for(int p = 0; p < PositionsTotal(); p++)
     {
      ulong ticket = PositionGetTicket(p);
      if(ticket == 0 || PositionGetInteger(POSITION_MAGIC) != WCU_MAGIC)
         continue;
      string comment = PositionGetString(POSITION_COMMENT);
      if(StringFind(comment, "WCU#") != 0)
         continue;
      ulong master = (ulong)StringToInteger(StringSubstr(comment, 4));
      if(master == 0 || FindCopy(master) >= 0)
         continue;
      MasterPos mp;
      mp.ticket = master;
      mp.symbol = PositionGetString(POSITION_SYMBOL);
      mp.base   = "";
      mp.side   = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? 0 : 1;
      mp.volume = 0;   // unknown: partial closes start being followed from the next master change
      mp.price  = 0;
      mp.sl     = 0;
      mp.tp     = 0;
      mp.time   = 0;
      int i = AddCopy(mp, "open", "");
      g_copies[i].client    = ticket;
      g_copies[i].volume    = PositionGetDouble(POSITION_VOLUME);
      g_copies[i].openPrice = PositionGetDouble(POSITION_PRICE_OPEN);
     }
   SaveState();
  }

void ShowStatus()
  {
   int open = 0;
   for(int i = 0; i < ArraySize(g_copies); i++)
      if(g_copies[i].status == "open")
         open++;
   string state = (g_fails > 0 || g_reason != "") ? g_reason : "Connected";
   Comment("WCU Copier ", WCU_VERSION, "\n",
           state, "\n",
           g_active ? "New trades: copying" : "New trades: not copying", "\n",
           "Risk per trade: ", DoubleToString(RiskPercent, 1), "%\n",
           "Open copied trades: ", open);
  }
//+------------------------------------------------------------------+
