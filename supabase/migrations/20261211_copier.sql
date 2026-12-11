-- WCU Copier: database tables.
-- Run this once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
--
-- Everything lives in a private "wcu" schema. Supabase's public API only exposes the "public"
-- schema, so these tables can't be read with the website's anon key. Only the website's server
-- (through DATABASE_URL) can reach them. Row level security is switched on as a second lock.

create schema if not exists wcu;

-- One row per client, linked to their Supabase login.
create table if not exists wcu.clients (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  -- The access code is shown to the client once; only its SHA-256 hash is stored.
  access_code_hash text unique,
  access_code_hint text,
  -- active: trades copy. paused: nothing new opens (unpaid statement, client request).
  -- blocked: the copier is refused entirely.
  status text not null default 'active' check (status in ('active', 'paused', 'blocked')),
  pause_reason text,
  created_at timestamptz not null default now()
);

-- The client's MT5 account, as the copier last reported it.
create table if not exists wcu.accounts (
  user_id uuid primary key references wcu.clients (user_id) on delete cascade,
  login_masked text,
  server text,
  currency text,
  balance numeric,
  equity numeric,
  risk_pct numeric,
  ea_version text,
  last_seen timestamptz
);

-- The master account's latest state: one row, replaced every time the master program reports.
create table if not exists wcu.master_state (
  id int primary key default 1 check (id = 1),
  seq bigint not null default 0,          -- goes up whenever the open positions change
  balance numeric,
  equity numeric,
  currency text,
  positions jsonb not null default '[]',
  paused boolean not null default false,  -- pause switch: no new copies open anywhere
  updated_at timestamptz not null default now()
);
insert into wcu.master_state (id) values (1) on conflict (id) do nothing;

-- Every master position, kept for history and statements.
create table if not exists wcu.master_positions (
  ticket bigint primary key,
  symbol text not null,
  base text,
  side text not null check (side in ('BUY', 'SELL')),
  volume numeric not null,
  open_price numeric not null,
  sl numeric,
  tp numeric,
  opened_at timestamptz,
  closed_at timestamptz
);

-- What each client's copier did with each master position.
create table if not exists wcu.copies (
  user_id uuid not null references wcu.clients (user_id) on delete cascade,
  master_ticket bigint not null,
  client_ticket bigint,
  status text not null check (status in ('open', 'closed', 'skipped', 'failed')),
  reason text,
  symbol text,
  side text,
  volume numeric,
  open_price numeric,
  close_price numeric,
  profit numeric,                         -- net of swap and commission, once closed
  opened_at timestamptz,
  closed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, master_ticket)
);
create index if not exists copies_user_closed on wcu.copies (user_id, closed_at);

alter table wcu.clients enable row level security;
alter table wcu.accounts enable row level security;
alter table wcu.master_state enable row level security;
alter table wcu.master_positions enable row level security;
alter table wcu.copies enable row level security;
