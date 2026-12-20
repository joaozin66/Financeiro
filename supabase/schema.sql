-- Cole este arquivo inteiro no Supabase: SQL Editor > New query > Run.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  color text not null default '#5b6673',
  kind text not null check (kind in ('expense','income','ignore')),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists public.items (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  connector_name text,
  status text,
  last_sync timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.accounts (
  id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  item_id text not null references public.items on delete cascade,
  name text not null,
  type text not null,
  subtype text,
  number text,
  balance numeric(14,2),
  updated_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  account_id text not null references public.accounts on delete cascade,
  date date not null,
  description text not null,
  amount numeric(14,2) not null,
  pluggy_category text,
  category_id uuid references public.categories on delete set null,
  auto boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists transactions_user_date on public.transactions (user_id, date desc);

create table if not exists public.rules (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  pattern text not null,
  category_id uuid not null references public.categories on delete cascade,
  primary key (user_id, pattern)
);

alter table public.categories enable row level security;
alter table public.items enable row level security;
alter table public.accounts enable row level security;
alter table public.transactions enable row level security;
alter table public.rules enable row level security;

do $$
declare t text;
begin
  foreach t in array array['categories','items','accounts','transactions','rules'] loop
    execute format('drop policy if exists "own rows" on public.%I', t);
    execute format('create policy "own rows" on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- Categorias iniciais para cada usuário novo
create or replace function public.seed_categories()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.categories (user_id, name, color, kind) values
    (new.id, 'Mercado', '#2e6f8e', 'expense'),
    (new.id, 'Moradia', '#7a5195', 'expense'),
    (new.id, 'Contas da casa', '#9c6644', 'expense'),
    (new.id, 'Transporte', '#ef5675', 'expense'),
    (new.id, 'Alimentação fora', '#ff764a', 'expense'),
    (new.id, 'Saúde', '#1f9e89', 'expense'),
    (new.id, 'Lazer', '#ffa600', 'expense'),
    (new.id, 'Assinaturas', '#5b6673', 'expense'),
    (new.id, 'Educação', '#3d7dd8', 'expense'),
    (new.id, 'Compras', '#c2185b', 'expense'),
    (new.id, 'Impostos e taxas', '#8d6e63', 'expense'),
    (new.id, 'Juros e tarifas', '#d84315', 'expense'),
    (new.id, 'Outros gastos', '#9aa6b2', 'expense'),
    (new.id, 'Salário', '#146c43', 'income'),
    (new.id, 'Rendimentos', '#2a9d8f', 'ignore'),
    (new.id, 'Presentes', '#e91e63', 'expense'),
    (new.id, 'Despesa com Pet', '#8e6c3a', 'expense'),
    (new.id, 'Despesa a Recuperar', '#7a5cff', 'expense'),
    (new.id, 'Outras receitas', '#4caf50', 'income'),
    (new.id, 'Investimentos', '#6c7a89', 'ignore'),
    (new.id, 'Pagamento de fatura', '#b0b8c1', 'ignore'),
    (new.id, 'Transferência entre contas', '#b0b8c1', 'ignore');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.seed_categories();

-- Projetos novos do Supabase não liberam as tabelas para a API automaticamente.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.categories, public.items, public.accounts, public.transactions, public.rules to authenticated;
grant all on public.categories, public.items, public.accounts, public.transactions, public.rules to service_role;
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
-- Liga cada transferência à conta do outro lado (rode uma vez; já incluído no schema.sql)
alter table public.transactions add column if not exists transfer_with text;
-- Data de pagamento (vencimento) da fatura do cartão
alter table public.accounts add column if not exists bill_due_day smallint check (bill_due_day between 1 and 31);
alter table public.accounts add column if not exists pluggy_due_date date;
-- Compras ainda pendentes (antes de entrar na fatura)
alter table public.transactions add column if not exists pending boolean not null default false;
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
create table if not exists public.previsoes (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  mes text not null,
  corte date not null,
  entrou numeric(14,2) not null,
  saiu numeric(14,2) not null,
  saldo_fim numeric(14,2) not null,
  aperto_de date not null,
  aperto_ate date not null,
  gravado_em timestamptz not null default now(),
  primary key (user_id, mes, corte)
);
alter table public.previsoes enable row level security;
drop policy if exists "own rows" on public.previsoes;
create policy "own rows" on public.previsoes for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.previsoes to authenticated;
grant all on public.previsoes to service_role;
