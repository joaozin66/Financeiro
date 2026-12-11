import type { SupabaseClient } from "@supabase/supabase-js";

/** Categorias do banco que indicam dinheiro mudando de lugar entre contas da mesma pessoa. */
const TRANSFER_CAT = /same person transfer|credit card payment|fixed income|variable income|investment|mutual fund|pension|savings/i;
/** Os DOIS lados de um par precisam ter um destes sinais (evita confundir reembolso de amigo com transferência). */
const HINT_CAT = /same person transfer|credit card payment|investment|fixed income|savings/i;
const HINT_DESC = /pagamento de fatura|pagamento recebido|pagamento da fatura|resgate|aplica[cç][aã]o|tesouro|cdb/i;
const NOT_TRANSFER = /tax|proceeds|dividend|interest/i;

type T = { id: string; account_id: string; date: string; amount: number; description: string; pluggy_category: string | null; category_id: string | null; auto: boolean };

const days = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 864e5;

/**
 * Marca como "Transferência entre contas" os lançamentos que são movimento entre as contas do usuário:
 * pagamento de fatura (conta -> cartão), aplicações e resgates (conta <-> investimentos) e transferências
 * entre contas próprias. Nunca mexe em lançamentos que o usuário classificou à mão.
 */
export async function detectTransfers(db: SupabaseClient, userId: string) {
  let { data: cat } = await db.from("categories").select("id").eq("user_id", userId).eq("name", "Transferência entre contas").maybeSingle();
  if (!cat) {
    const ins = await db.from("categories").insert({ user_id: userId, name: "Transferência entre contas", color: "#b0b8c1", kind: "ignore" }).select("id").single();
    if (ins.error) throw ins.error;
    cat = ins.data;
  }
  const catId = cat!.id as string;

    const { data: pf } = await db.from("profiles").select("import_start").eq("user_id", userId).maybeSingle();
  const back = new Date(); back.setMonth(back.getMonth() - 13);
  const start: string = (pf?.import_start as string | null) ?? back.toISOString().slice(0, 10);
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("transactions")
      .select("id,account_id,date,description,amount,pluggy_category,category_id,auto")
      .eq("user_id", userId).gte("date", start).order("date").range(from, from + 999);
    if (error) throw error;
    rows.push(...(data as T[]).map((t) => ({ ...t, amount: Number(t.amount) })));
    if (!data || data.length < 1000) break;
  }
  const free = (t: T) => !t.category_id || t.auto; // o que o usuário escolheu à mão não é alterado
  const marks = new Map<string, string>(); // id -> conta de destino/origem ("INVEST" para investimentos)

  // 1) Pares: mesma quantia saindo de uma conta e entrando em outra em até 3 dias.
  const ins = rows.filter((t) => t.amount > 0 && free(t));
  const used = new Set<string>();
  for (const o of rows) {
    if (o.amount >= 0 || !free(o) || marks.has(o.id)) continue;
    const hint = (t: T) => HINT_CAT.test(t.pluggy_category ?? "") || HINT_DESC.test(t.description);
    if (!hint(o)) continue;
    const match = ins.find((i) => !used.has(i.id) && i.account_id !== o.account_id
      && Math.abs(i.amount + o.amount) < 0.005 && days(i.date, o.date) <= 3 && hint(i));
    if (match) {
      used.add(match.id);
      marks.set(o.id, match.account_id);
      marks.set(match.id, o.account_id);
    }
  }
  // 2) Categoria do banco já diz que é transferência/aplicação/resgate/fatura.
  for (const t of rows) {
    if (marks.has(t.id) || !free(t) || !t.pluggy_category) continue;
    if (TRANSFER_CAT.test(t.pluggy_category) && !NOT_TRANSFER.test(t.pluggy_category)) {
      marks.set(t.id, /invest|income|fund|pension|savings/i.test(t.pluggy_category) ? "INVEST" : "");
    }
  }

  // Desfaz marcações automáticas antigas que não se confirmam mais (voltam para "A classificar").
  const stale = rows.filter((t) => t.category_id === catId && t.auto && !marks.has(t.id)).map((t) => t.id);
  for (let i = 0; i < stale.length; i += 200) {
    await db.from("transactions").update({ category_id: null, auto: false, transfer_with: null }).in("id", stale.slice(i, i + 200)).eq("user_id", userId);
  }

  // Grava agrupando por conta de contrapartida.
  const groups = new Map<string, string[]>();
  for (const [id, w] of marks) groups.set(w, [...(groups.get(w) ?? []), id]);
  for (const [w, ids] of groups) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await db.from("transactions")
        .update({ category_id: catId, auto: true, transfer_with: w || null })
        .in("id", ids.slice(i, i + 200)).eq("user_id", userId);
      if (error) throw error;
    }
  }
  return { transfers: marks.size };
}
