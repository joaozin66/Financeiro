-- Compras ainda pendentes (antes de entrar na fatura)
alter table public.transactions add column if not exists pending boolean not null default false;
