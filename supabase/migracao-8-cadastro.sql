-- Cadastro simples (nome, sobrenome, usuário, senha) e importação por arquivo OFX
alter table public.accounts alter column item_id drop not null;
alter table public.accounts add column if not exists manual boolean not null default false;

create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  first_name text not null,
  last_name text not null default '',
  username text unique,
  import_mode text not null default 'ofx' check (import_mode in ('ofx','pluggy')),
  n_checking smallint not null default 1,
  n_cards smallint not null default 0,
  has_investments boolean not null default false,
  import_start date,
  balance_start date,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists "own rows" on public.profiles;
create policy "own rows" on public.profiles for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.profiles to authenticated;
grant all on public.profiles to service_role;
