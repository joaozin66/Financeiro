-- Liga cada transferência à conta do outro lado (rode uma vez; já incluído no schema.sql)
alter table public.transactions add column if not exists transfer_with text;
