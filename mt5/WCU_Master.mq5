//+------------------------------------------------------------------+
//| WCU_Master.mq5                                                   |
//| Runs on the Winners Circle master account. Sends its open        |
//| positions to the WCU server so every client copier can mirror    |
//| them. It never places, changes or closes a trade itself.         |
//+------------------------------------------------------------------+
#property copyright   "Winners Circle University"
#property version     "1.00"
#property description "Sends this account's open positions to Winners Circle for the client copiers."

input string ServerUrl      = "https://winners-circle-university.vercel.app"; // Website address (no / at the end)
input string MasterKey      = "";    // Master key: the same value as COPIER_MASTER_KEY in Vercel
input bool   PauseNewCopies = false; // Pause: copiers stop opening new trades (closes still copy)
input string OnlySymbols    = "";    // Only send these symbols, comma separated (empty = all)
input int    HeartbeatSec   = 5;     // Send at least this often, even when nothing changed

string g_lastSig    = "";
ulong  g_lastSentMs = 0;
bool   g_dirty      = true;
int    g_fails      = 0;
string g_status     = "Starting";
int    g_open       = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   if(StringLen(MasterKey) < 24)
     {
      Alert("WCU Master: enter the master key (at least 24 characters) in the inputs.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   EventSetMillisecondTimer(500);
   ShowStatus();
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

// Any trade activity: send straight away instead of waiting for the next heartbeat
void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
  {
   g_dirty = true;
  }

void OnTimer()
  {
   string sig;
   string payload = BuildPayload(sig);
   ulong  now = GetTickCount64();
   bool changed = (sig != g_lastSig);
   if(!changed && !g_dirty && now - g_lastSentMs < (ulong)MathMax(HeartbeatSec, 1) * 1000)
      return;
   if(Send(payload))
     {
      g_lastSig = sig;
      g_dirty = false;
      g_fails = 0;
     }
   else
      g_fails++;
   g_lastSentMs = now;   // also spaces out retries after a failure
   ShowStatus();
  }

//+------------------------------------------------------------------+
bool SymbolAllowed(const string sym)
  {
   if(OnlySymbols == "")
      return(true);
   string parts[];
   int n = StringSplit(OnlySymbols, ',', parts);
   for(int i = 0; i < n; i++)
     {
      string p = parts[i];
      StringTrimLeft(p);
      StringTrimRight(p);
      if(p == sym)
         return(true);
     }
   return(false);
  }

// "XAUUSD" for gold whatever the broker calls it (GOLD, XAUUSDm, XAUUSD.r…), so clients can match it
string BaseOf(const string sym)
  {
   string b = SymbolInfoString(sym, SYMBOL_CURRENCY_BASE);
   string q = SymbolInfoString(sym, SYMBOL_CURRENCY_PROFIT);
   if(b == "" || q == "" || b == q)
      return("");
   return(b + q);
  }

string JsonEscape(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   return(s);
  }

// Builds the JSON body. sig gets the same data without the ages, to tell whether anything changed.
string BuildPayload(string &sig)
  {
   datetime serverNow = TimeTradeServer();
   string list = "";
   sig = PauseNewCopies ? "P|" : "R|";
   g_open = 0;
   int total = PositionsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      if(!SymbolAllowed(sym))
         continue;
      int    digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      string side   = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      string vol    = DoubleToString(PositionGetDouble(POSITION_VOLUME), 2);
      string price  = DoubleToString(PositionGetDouble(POSITION_PRICE_OPEN), digits);
      string sl     = DoubleToString(PositionGetDouble(POSITION_SL), digits);
      string tp     = DoubleToString(PositionGetDouble(POSITION_TP), digits);
      long   age    = (long)serverNow - PositionGetInteger(POSITION_TIME);
      if(age < 0)
         age = 0;
      string core = "\"ticket\":" + IntegerToString((long)ticket) +
                    ",\"symbol\":\"" + JsonEscape(sym) + "\"" +
                    ",\"base\":\"" + BaseOf(sym) + "\"" +
                    ",\"side\":\"" + side + "\"" +
                    ",\"volume\":" + vol + ",\"price\":" + price + ",\"sl\":" + sl + ",\"tp\":" + tp;
      if(g_open > 0)
         list += ",";
      list += "{" + core + ",\"age\":" + IntegerToString(age) + "}";
      sig  += core + ";";
      g_open++;
     }
   string acct = ",\"balance\":" + DoubleToString(AccountInfoDouble(ACCOUNT_BALANCE), 2) +
                 ",\"equity\":" + DoubleToString(AccountInfoDouble(ACCOUNT_EQUITY), 2) +
                 ",\"currency\":\"" + AccountInfoString(ACCOUNT_CURRENCY) + "\"" +
                 ",\"paused\":" + (PauseNewCopies ? "true" : "false");
   return("{\"positions\":[" + list + "]" + acct + "}");
  }

bool Send(const string json)
  {
   char   data[], result[];
   string resHeaders;
   int    len = StringToCharArray(json, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, len - 1);   // drop the terminating zero, or the server can't read the JSON
   string headers = "Content-Type: application/json\r\nX-WCU-Key: " + MasterKey + "\r\n";
   ResetLastError();
   int code = WebRequest("POST", ServerUrl + "/api/copier/master", headers, 5000, data, result, resHeaders);
   if(code == -1)
     {
      int err = GetLastError();
      if(err == 4014)
         g_status = "Add " + ServerUrl + " under Tools > Options > Expert Advisors > Allow WebRequest";
      else
         g_status = "No connection to the server (error " + IntegerToString(err) + ")";
      return(false);
     }
   if(code == 401)
     {
      g_status = "Wrong master key";
      return(false);
     }
   if(code != 200)
     {
      g_status = "Server error " + IntegerToString(code) + ": " + CharArrayToString(result, 0, 200, CP_UTF8);
      return(false);
     }
   g_status = "Connected";
   return(true);
  }

void ShowStatus()
  {
   Comment("WCU Master 1.00\n",
           g_status, (g_fails > 1 ? "  (" + IntegerToString(g_fails) + " failed sends in a row)" : ""), "\n",
           "Open positions sent: ", g_open, "\n",
           PauseNewCopies ? "PAUSED: clients won't open new trades" : "Copying: on");
  }
//+------------------------------------------------------------------+
