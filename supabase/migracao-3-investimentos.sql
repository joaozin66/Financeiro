-- Investimentos (rode uma vez no SQL Editor; já incluído no schema.sql)
create table if not exists public.investments (
  id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  item_id text not null references public.items on delete cascade,
  name text not null,
  code text,
  type text,
  subtype text,
  issuer text,
  balance numeric(16,2),
  amount_original numeric(16,2),
  amount_profit numeric(16,2),
  due_date date,
  rate numeric,
  rate_type text,
  last_month_rate numeric,
  last_twelve_months_rate numeric,
  annual_rate numeric,
  status text,
  updated_at timestamptz not null default now()
);
create table if not exists public.investment_snapshots (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  total numeric(16,2) not null,
  primary key (user_id, day)
);
alter table public.investments enable row level security;
alter table public.investment_snapshots enable row level security;
drop policy if exists "own rows" on public.investments;
create policy "own rows" on public.investments for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own rows" on public.investment_snapshots;
create policy "own rows" on public.investment_snapshots for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.investments, public.investment_snapshots to authenticated;
grant all on public.investments, public.investment_snapshots to service_role;
