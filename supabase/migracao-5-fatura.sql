-- Data de pagamento (vencimento) da fatura do cartão
alter table public.accounts add column if not exists bill_due_day smallint check (bill_due_day between 1 and 31);
alter table public.accounts add column if not exists pluggy_due_date date;
