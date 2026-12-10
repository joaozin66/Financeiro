# Minhas finanças

App de controle financeiro pessoal. Os lançamentos da conta corrente e do cartão de crédito chegam
automaticamente do banco (Open Finance, via Meu Pluggy) e você só escolhe a categoria de cada um.
Funciona no navegador e no celular (dá para "Adicionar à tela inicial") e fica salvo na nuvem.

**Tecnologia:** Next.js (site) · Supabase (banco de dados e login) · Vercel (hospedagem) · Pluggy (conexão com o banco).

## Como funciona

- **Classificar:** mostra um lançamento por vez. Toque na categoria. Com a opção "lançamentos parecidos"
  ligada, o app aprende: compras com a mesma descrição passam a ser classificadas sozinhas.
- **Lançamentos:** lista do mês, com filtro por conta/cartão e busca. Dá para trocar a categoria.
- **Resumo:** quanto entrou, saiu e sobrou no mês, e os gastos por categoria.
  "Pagamento de fatura" e "Transferência entre contas" não entram na conta, para não contar o gasto duas vezes.
- **Ajustes:** conectar bancos, criar categorias, sair.
- A Vercel busca lançamentos novos todo dia às 6h (horário de Brasília). Também há o botão "Atualizar".

## Passo a passo para colocar no ar

Nenhuma senha ou chave vai no código. Elas ficam só nas configurações da Vercel.

### 1. Supabase (banco de dados)
1. Crie uma conta em https://supabase.com e um projeto novo (região São Paulo). Guarde a senha do banco num lugar seguro.
2. Abra **SQL Editor → New query**, cole todo o conteúdo de `supabase/schema.sql` e clique **Run**.
3. Em **Project Settings → API**, você vai copiar três valores no passo 3: *Project URL*, a chave *anon / publishable* e a chave *service_role / secret*.

### 2. Pluggy (conexão com o banco) — faça só quando for usar, o teste dura 15 dias
1. Crie conta em https://dashboard.pluggy.ai e crie uma **Application**. Copie *Client ID* e *Client Secret*.
2. No painel, adicione o conector **MeuPluggy** à lista de conectores da aplicação.
3. Em https://meu.pluggy.ai, entre e conecte Nubank, Bradesco e Rico pelo Open Finance.

### 3. Vercel (colocar o site no ar)
1. Crie conta em https://vercel.com entrando com o GitHub.
2. **Add New → Project**, escolha este repositório.
3. Em **Environment Variables**, adicione (nomes iguais aos de `.env.example`):
   - `NEXT_PUBLIC_SUPABASE_URL` = Project URL do Supabase
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = chave anon/publishable
   - `SUPABASE_SERVICE_ROLE_KEY` = chave service_role/secret
   - `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`
   - `CRON_SECRET` = qualquer texto longo e aleatório
4. Clique **Deploy**. Anote o endereço (ex.: `https://financeiro-xxx.vercel.app`).
5. No Supabase, em **Authentication → URL Configuration**, coloque esse endereço em *Site URL*.

> Sempre que mudar uma variável na Vercel, publique de novo (Deployments → ⋯ → Redeploy) para ela valer.

### 4. Usar
1. Abra o endereço, crie sua conta e confirme o email.
2. Em **Ajustes → Conectar banco**, procure **MeuPluggy** na lista e autorize com a mesma conta do meu.pluggy.ai. Os últimos 12 meses são importados.
   Se o MeuPluggy não aparecer, abra o Demo no painel da Pluggy, conecte o MeuPluggy lá, copie o **Item ID** e cole em **Ajustes → Já tenho um Item ID**.
3. No celular, abra o site e use "Adicionar à tela inicial".

## Desenvolvimento local

```bash
cp .env.example .env.local   # preencha os valores
npm install
npm run dev
```
