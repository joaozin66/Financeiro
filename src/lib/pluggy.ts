import type { SupabaseClient } from "@supabase/supabase-js";
import { normalize } from "./text";
import { detectTransfers } from "./transfers";

const BASE = "https://api.pluggy.ai";

async function apiKey(): Promise<string> {
  const res = await fetch(`${BASE}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: process.env.PLUGGY_CLIENT_ID?.trim(),
      clientSecret: process.env.PLUGGY_CLIENT_SECRET?.trim(),
    }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Pluggy recusou as chaves (${res.status}). Confira PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET.`);
  return (await res.json()).apiKey;
}

async function get<T>(key: string, path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { headers: { "X-API-KEY": key }, cache: "no-store" });
  if (!res.ok) throw new Error(`Pluggy ${path.split("?")[0]} respondeu ${res.status}`);
  return res.json();
}

export async function createConnectToken(itemId?: string) {
  const key = await apiKey();
  const res = await fetch(`${BASE}/connect_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": key },
    body: JSON.stringify(itemId ? { itemId } : {}),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Não foi possível abrir a conexão (${res.status})`);
  return (await res.json()).accessToken as string;
}

type PItem = { id: string; status: string; connector?: { name: string } };
type PAccount = { id: string; name: string; type: string; subtype?: string; number?: string; balance?: number; marketingName?: string; creditData?: { balanceDueDate?: string | null } };
type PTx = { id: string; date: string; description: string; amount: number; type: "DEBIT" | "CREDIT"; category?: string; status?: string };

export async function getItem(itemId: string) {
  const key = await apiKey();
  return get<PItem>(key, `/items/${encodeURIComponent(itemId)}`);
}

async function allTransactions(key: string, accountId: string, dateFrom: string) {
  const out: PTx[] = [];
  let q: string | null = `?accountId=${encodeURIComponent(accountId)}&dateFrom=${dateFrom}`;
  for (let i = 0; q && i < 40; i++) {
    const page: { results: PTx[]; next: string | null } = await get(key, `/v2/transactions${q}`);
    out.push(...page.results);
    q = page.next;
  }
  return out;
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

type PInv = {
  id: string; name: string; code?: string; type?: string; subtype?: string; issuer?: string; status?: string;
  balance?: number; amountOriginal?: number; amountProfit?: number; dueDate?: string; rate?: number; rateType?: string;
  lastMonthRate?: number; lastTwelveMonthsRate?: number; annualRate?: number;
};

async function syncInvestments(db: SupabaseClient, key: string, userId: string, itemId: string) {
  const all: PInv[] = [];
  let q: string | null = `?itemId=${encodeURIComponent(itemId)}`;
  for (let i = 0; q && i < 20; i++) {
    const res = await fetch(`${BASE}/v2/investments${q}`, { headers: { "X-API-KEY": key }, cache: "no-store" });
    if (!res.ok) return; // conexão sem investimentos ou produto indisponível
    const page: { results: PInv[]; next: string | null } = await res.json();
    all.push(...page.results);
    q = page.next;
  }
  const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);
  const rows = all.map((v) => ({
    id: v.id, user_id: userId, item_id: itemId, name: v.name, code: v.code ?? null, type: v.type ?? null,
    subtype: v.subtype ?? null, issuer: v.issuer ?? null, balance: n(v.balance), amount_original: n(v.amountOriginal),
    amount_profit: n(v.amountProfit), due_date: v.dueDate ? v.dueDate.slice(0, 10) : null, rate: n(v.rate),
    rate_type: v.rateType ?? null, last_month_rate: n(v.lastMonthRate), last_twelve_months_rate: n(v.lastTwelveMonthsRate),
    annual_rate: n(v.annualRate), status: v.status ?? null, updated_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error } = await db.from("investments").upsert(rows);
    if (error) throw error;
  }
  const ids = rows.map((r) => r.id);
  let del = db.from("investments").delete().eq("item_id", itemId).eq("user_id", userId);
  if (ids.length) del = del.not("id", "in", `(${ids.map((i) => `"${i}"`).join(",")})`);
  await del;
}

async function snapshotInvestments(db: SupabaseClient, userId: string) {
  const { data } = await db.from("investments").select("balance,status").eq("user_id", userId);
  const total = (data ?? []).filter((r) => r.status !== "TOTAL_WITHDRAWAL").reduce((s, r) => s + (Number(r.balance) || 0), 0);
  await db.from("investment_snapshots").upsert({ user_id: userId, day: isoDay(new Date()), total });
}

/** Busca contas e lançamentos de todas as conexões de um usuário e grava no banco. */
export async function syncUser(db: SupabaseClient, userId: string) {
  const key = await apiKey();
  const { data: items, error } = await db.from("items").select("id,last_sync").eq("user_id", userId);
  if (error) throw error;
  const { data: rules } = await db.from("rules").select("pattern,category_id").eq("user_id", userId);
  const ruleMap = new Map((rules ?? []).map((r) => [r.pattern, r.category_id as string]));
  let added = 0;
  const { data: pf } = await db.from("profiles").select("import_start").eq("user_id", userId).maybeSingle();
  const IMPORT_START: string = (pf?.import_start as string | null) ?? "1900-01-01";

  for (const item of items ?? []) {
    const info = await get<PItem>(key, `/items/${encodeURIComponent(item.id)}`);
    const from = new Date();
    if (item.last_sync) from.setTime(new Date(item.last_sync).getTime() - 30 * 864e5);
    else from.setMonth(from.getMonth() - 12);
    if (isoDay(from) < IMPORT_START) from.setTime(new Date(IMPORT_START + "T00:00:00Z").getTime());

    const accounts = await get<{ results: PAccount[] }>(key, `/accounts?itemId=${encodeURIComponent(item.id)}`);
    if (accounts.results.length) {
      const { error: e } = await db.from("accounts").upsert(
        accounts.results.map((a) => ({
          id: a.id, user_id: userId, item_id: item.id, name: a.marketingName || a.name,
          type: a.type, subtype: a.subtype ?? null, number: a.number ?? null,
          balance: a.balance ?? null, pluggy_due_date: a.creditData?.balanceDueDate?.slice(0, 10) ?? null, updated_at: new Date().toISOString(),
        })),
      );
      if (e) throw e;
    }

    for (const acc of accounts.results) {
      // Compras pendentes (ainda não lançadas na fatura) também entram, para você classificar logo.
      // Parcelas futuras (datas depois de hoje) ficam fora: ainda não aconteceram.
      const today = isoDay(new Date(Date.now() + 864e5));
      const txs = (await allTransactions(key, acc.id, isoDay(from))).filter((t) => t.date.slice(0, 10) >= IMPORT_START && t.date.slice(0, 10) <= today);
      const returned = new Set(txs.map((t) => t.id));
      // Pendentes que o banco não devolve mais: viraram lançamento definitivo (com outro id) ou foram canceladas.
      const { data: pend } = await db.from("transactions").select("id,date,description,amount,category_id,auto,transfer_with")
        .eq("user_id", userId).eq("account_id", acc.id).eq("pending", true).gte("date", isoDay(from));
      const stale = (pend ?? []).filter((p) => !returned.has(p.id));
      if (!txs.length && !stale.length) continue;
      const { data: existing } = txs.length ? await db.from("transactions").select("id").in("id", txs.map((t) => t.id)) : { data: [] };
      const known = new Set((existing ?? []).map((r) => r.id));
      const row = (t: PTx) => ({
        id: t.id, user_id: userId, account_id: acc.id, date: t.date.slice(0, 10),
        description: t.description,
        amount: t.type === "DEBIT" ? -Math.abs(t.amount) : Math.abs(t.amount),
        pluggy_category: t.category ?? null,
        pending: t.status === "PENDING",
      });
      const usedStale = new Set<string>();
      const fresh = txs.filter((t) => !known.has(t.id)).map((t) => {
        const r = row(t);
        // Herda a categoria que você já deu quando a compra estava pendente.
        const prev = stale.find((p) => !usedStale.has(p.id) && Math.abs(Number(p.amount) - r.amount) < 0.005
          && Math.abs(new Date(p.date).getTime() - new Date(r.date).getTime()) <= 5 * 864e5
          && (normalize(p.description) === normalize(t.description) || normalize(t.description).startsWith(normalize(p.description).slice(0, 8))));
        if (prev && prev.category_id) { usedStale.add(prev.id); return { ...r, category_id: prev.category_id, auto: prev.auto, transfer_with: prev.transfer_with }; }
        const cat = ruleMap.get(normalize(t.description));
        return { ...r, category_id: cat ?? null, auto: !!cat };
      });
      if (stale.length) {
        const { error: e } = await db.from("transactions").delete().in("id", stale.map((p) => p.id)).eq("user_id", userId);
        if (e) throw e;
      }
      const old = txs.filter((t) => known.has(t.id)).map(row);
      if (fresh.length) {
        const { error: e } = await db.from("transactions").insert(fresh);
        if (e) throw e;
        added += fresh.length;
      }
      if (old.length) {
        const { error: e } = await db.from("transactions").upsert(old);
        if (e) throw e;
      }
    }

    await syncInvestments(db, key, userId, item.id);

    await db.from("items").update({
      status: info.status, connector_name: info.connector?.name ?? null, last_sync: new Date().toISOString(),
    }).eq("id", item.id);
  }
  await snapshotInvestments(db, userId);
  const { transfers } = await detectTransfers(db, userId);
  return { added, transfers };
}
