-- Pagamentos recorrentes informados pelo titular (parcelas ou até segunda ordem)
create table if not exists public.recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pattern text not null,
  label text not null,
  account_id text references public.accounts on delete cascade,
  category_id uuid references public.categories on delete set null,
  amount numeric not null,
  day smallint not null check (day between 1 and 31),
  start_month text not null,
  installments int check (installments is null or installments > 0),
  ended_month text,
  created_at timestamptz not null default now()
);
alter table public.recurrences enable row level security;
drop policy if exists "own rows" on public.recurrences;
create policy "own rows" on public.recurrences for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.recurrences to authenticated;
grant all on public.recurrences to service_role;
