-- Previsões gravadas: o que o app previu para o mês aberto, para comparar quando o mês fechar (regras.md, Aferição)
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
