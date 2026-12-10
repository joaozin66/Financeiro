-- Novas categorias padrão (rode uma vez no SQL Editor; o schema.sql já inclui para contas novas).
insert into public.categories (user_id, name, color, kind)
select u.id, v.name, v.color, v.kind
from auth.users u
cross join (values
  ('Investimentos', '#6c7a89', 'ignore'),
  ('Impostos e taxas', '#8d6e63', 'expense'),
  ('Juros e tarifas', '#d84315', 'expense')
) as v(name, color, kind)
on conflict (user_id, name) do nothing;
