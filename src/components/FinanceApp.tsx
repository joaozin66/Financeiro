"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { createClient } from "@/lib/supabase/client";
import { normalize, USER_DOMAIN } from "@/lib/text";
import { decodeOfx, parseOfx } from "@/lib/ofx";
import { ptCategory, suggestName } from "@/lib/suggest";
import * as PV from "@/lib/previsao";

const PluggyConnect = dynamic(() => import("react-pluggy-connect").then((m) => m.PluggyConnect), { ssr: false });

type Cat = { id: string; name: string; color: string; kind: "expense" | "income" | "ignore" };
type Acc = { id: string; name: string; type: string; number: string | null; balance: number | null; bill_due_day: number | null; pluggy_due_date: string | null; manual?: boolean };
type Profile = { first_name: string; last_name: string; username: string | null; import_mode: "ofx" | "pluggy"; n_checking: number; n_cards: number; has_investments: boolean; import_start: string | null; balance_start: string | null };
type Tx = { id: string; account_id: string; date: string; description: string; amount: number; pluggy_category: string | null; category_id: string | null; auto: boolean; transfer_with: string | null; pending?: boolean | null };
type Item = { id: string; connector_name: string | null; status: string | null; last_sync: string | null };
type View = "home" | "inbox" | "acc" | "sum" | "cut" | "inv" | "set";
type Inv = { id: string; item_id: string; name: string; code: string | null; type: string | null; subtype: string | null; issuer: string | null; balance: number | null; amount_original: number | null; amount_profit: number | null; due_date: string | null; rate: number | null; rate_type: string | null; last_twelve_months_rate: number | null; status: string | null };
type Snap = { day: string; total: number };
const INV_TYPE: Record<string, string> = { FIXED_INCOME: "Renda fixa", EQUITY: "Ações", ETF: "ETFs", MUTUAL_FUND: "Fundos", SECURITY: "Previdência", COE: "COE", OTHER: "Outros" };
const INV_SUB: Record<string, string> = { TREASURY: "Tesouro Direto", CDB: "CDB", LCI: "LCI", LCA: "LCA", LC: "LC", CRI: "CRI", CRA: "CRA", DEBENTURES: "Debêntures", CORPORATE_DEBT: "Crédito privado", STOCK: "Ação", REAL_ESTATE_FUND: "FII", BDR: "BDR", PENSION: "Previdência", INVESTMENT_FUND: "Fundo", MULTIMARKET_FUND: "Multimercado", FIXED_INCOME_FUND: "Fundo de renda fixa", STOCK_FUND: "Fundo de ações", EXCHANGE_FUND: "Fundo cambial", OFFSHORE_FUND: "Fundo exterior", ETF: "ETF", COE: "COE", PGBL: "PGBL", VGBL: "VGBL" };
const INV_COLOR: Record<string, string> = { FIXED_INCOME: "#2e6f8e", EQUITY: "#c2185b", ETF: "#7a5195", MUTUAL_FUND: "#ffa600", SECURITY: "#1f9e89", COE: "#ef5675", OTHER: "#9aa6b2" };
const pct = (v: number | null) => (v === null || v === undefined ? "–" : `${(Math.abs(v) < 1 && v !== 0 ? v * 100 : v).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`);
type Rule = { pattern: string; category_id: string };

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const day = (s: string) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }); };
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const monthName = (m: string) => { const [y, mo] = m.split("-").map(Number); return new Date(y, mo - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); };

async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Erro ${res.status}`);
  return json;
}

export default function FinanceApp() {
  const sb = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>("home");
  const [rules, setRules] = useState<Rule[]>([]);
  const [invs, setInvs] = useState<Inv[]>([]);
  const [snaps, setSnaps] = useState<Snap[]>([]);
  const [invGroup, setInvGroup] = useState<"type" | "bank">("type");
  const [cats, setCats] = useState<Cat[]>([]);
  const [accs, setAccs] = useState<Acc[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(thisMonth());
  const [accFilter, setAccFilter] = useState("all");
  const [ledger, setLedger] = useState("");
  const [scope, setScope] = useState<"all" | "bank" | "card">("all");
  const [q, setQ] = useState("");
  const [calDay, setCalDay] = useState(0);
  const [prof, setProf] = useState<Profile | null>(null);
  const [me, setMe] = useState<{ id: string; email: string; created: string; last: string } | null>(null);
  const [pw, setPw] = useState({ a: "", b: "", open: false });
  const [recMail, setRecMail] = useState<string | null>(null);
  const [similar, setSimilar] = useState(true);
  const [last, setLast] = useState<{ ids: string[]; name: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [manualId, setManualId] = useState("");
  const [pick, setPick] = useState("");
  const [pickTo, setPickTo] = useState("");
  const [newCat, setNewCat] = useState({ name: "", kind: "expense" as Cat["kind"], color: "#2e6f8e" });
  // Itens marcados para cancelar (quem marca é a pessoa); ficam só neste navegador.
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  useEffect(() => { try { const v = localStorage.getItem("cortes"); if (v) setTimeout(() => setMarked(JSON.parse(v)), 0); } catch { /* navegador sem armazenamento */ } }, []);
  const toggleCut = (k: string, v: boolean) => setMarked((p) => { const n = { ...p, [k]: v }; try { localStorage.setItem("cortes", JSON.stringify(n)); } catch { /* ignora */ } return n; });
  type Saved = { mes: string; corte: string; entrou: number; saiu: number; saldo_fim: number; aperto_de: string; aperto_ate: string; gravado_em: string };
  const [saved, setSaved] = useState<Saved[]>([]);

  const load = useCallback(async () => {
    sb.auth.getUser().then(({ data }) => { const u = data.user; if (u) setMe({ id: u.id, email: u.email ?? "", created: u.created_at, last: u.last_sign_in_at ?? "" }); });
    const { data: pf } = await sb.from("profiles").select("first_name,last_name,username,import_mode,n_checking,n_cards,has_investments,import_start,balance_start").maybeSingle();
    setProf((pf as Profile) ?? null);
    const [c, a, i, r, iv, sn] = await Promise.all([
      sb.from("categories").select("id,name,color,kind").order("name"),
      sb.from("accounts").select("id,name,type,number,balance,bill_due_day,pluggy_due_date,manual").order("name"),
      sb.from("items").select("id,connector_name,status,last_sync").order("created_at"),
      sb.from("rules").select("pattern,category_id"),
      sb.from("investments").select("id,item_id,name,code,type,subtype,issuer,balance,amount_original,amount_profit,due_date,rate,rate_type,last_twelve_months_rate,status").order("balance", { ascending: false }),
      sb.from("investment_snapshots").select("day,total").order("day").limit(400),
    ]);
    // Previsões gravadas (tabela opcional: sem ela, a aferição usa só o teste no passado)
    sb.from("previsoes").select("mes,corte,entrou,saiu,saldo_fim,aperto_de,aperto_ate,gravado_em").order("corte").then(({ data }) => setSaved(((data as Saved[]) ?? []).map((x) => ({ ...x, entrou: Number(x.entrou), saiu: Number(x.saiu), saldo_fim: Number(x.saldo_fim) }))), () => null);
    const all: Tx[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("transactions")
        .select("id,account_id,date,description,amount,pluggy_category,category_id,auto,transfer_with,pending")
        .gte("date", (pf as Profile | null)?.import_start ?? "1900-01-01").order("date", { ascending: false }).range(from, from + 999);
      if (error) { setMsg({ t: error.message, err: true }); break; }
      all.push(...(data as Tx[]).map((t) => ({ ...t, amount: Number(t.amount) })));
      if (!data || data.length < 1000) break;
    }
    setCats((c.data as Cat[]) ?? []);
    setAccs((a.data as Acc[]) ?? []);
    setItems((i.data as Item[]) ?? []);
    setRules((r.data as Rule[]) ?? []);
    setInvs(((iv.data as Inv[]) ?? []).map((x) => ({ ...x, balance: x.balance === null ? null : Number(x.balance), amount_original: x.amount_original === null ? null : Number(x.amount_original), amount_profit: x.amount_profit === null ? null : Number(x.amount_profit) })));
    setSnaps(((sn.data as Snap[]) ?? []).map((x) => ({ ...x, total: Number(x.total) })));
    setTxs(all);
    setLoading(false);
  }, [sb]);

  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  useEffect(() => {
    if (view !== "inbox") return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input,select,textarea") || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter" && !el.closest("button")) document.querySelector<HTMLButtonElement>(".sugbtn")?.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  const catById = useMemo(() => Object.fromEntries(cats.map((c) => [c.id, c])), [cats]);
  const accById = useMemo(() => Object.fromEntries(accs.map((a) => [a.id, a])), [accs]);
  const accLabel = (id: string) => { const a = accById[id]; if (!a) return ""; return a.type === "CREDIT" ? `Cartão ${a.name}` : a.name; };
  const isCard = (t: Tx) => accById[t.account_id]?.type === "CREDIT";
  const inScope = (t: Tx) => scope === "all" || (scope === "card") === isCard(t);
  // Saldo em atraso/rotativo do cartão: o banco tira da fatura vencida ("Crédito de atraso") e põe na seguinte ("Saldo em atraso").
  // Não é gasto nem pagamento: é a dívida que ficou pendente e passou para o mês seguinte.
  const CARRY = /^(saldo em (atraso|rotativo)|cr[eé]dito de (atraso|rotativo))/i;
  const isCarry = (t: Tx) => accById[t.account_id]?.type === "CREDIT" && CARRY.test(t.description.trim());
  const shiftMonth = (m: string, n: number) => { const x = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + n, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; };
  const carryIn = (accId: string, m: string) => txs.filter((t) => t.account_id === accId && t.date.startsWith(m) && isCarry(t) && t.amount < 0).reduce((s, t) => s + t.amount, 0);
  const inbox = txs.filter((t) => !t.category_id && !isCarry(t));
  // Início dos dados e do controle de saldo: vêm do seu cadastro; sem data marcada, do primeiro lançamento importado.
  const firstTx = txs.reduce((m, t) => (t.date < m ? t.date : m), "9999-12-31");
  const IMPORT_START = prof?.import_start ?? (firstTx === "9999-12-31" ? `${thisMonth()}-01` : `${firstTx.slice(0, 7)}-01`);
  const BALANCE_START = prof?.balance_start ?? IMPORT_START;
  const isOfx = prof ? prof.import_mode === "ofx" : !items.length;
  const srcName = isOfx ? "arquivos OFX importados" : "integração com o banco";
  // Caixa = o que passou pela conta corrente. Fatura paga é saída; transferência entre contas minhas, investimento e rendimento ficam fora.
  const bankIds = new Set(accs.filter((a) => a.type !== "CREDIT").map((a) => a.id));
  const isFatura = (t: Tx) => catById[t.category_id ?? ""]?.name === "Pagamento de fatura" || (!!t.transfer_with && accById[t.transfer_with]?.type === "CREDIT");
  const isCash = (t: Tx) => bankIds.has(t.account_id) && (catById[t.category_id ?? ""]?.kind !== "ignore" || isFatura(t));
  const lastBankDay = txs.filter((t) => bankIds.has(t.account_id)).reduce((m, t) => (t.date > m ? t.date : m), "");
  const monthEnd = (m: string) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0); return `${m}-${String(d.getDate()).padStart(2, "0")}`; };
  // O mês está aberto enquanto a conta corrente não chegou ao último dia dele.
  const isOpen = (m: string) => !lastBankDay || lastBankDay < monthEnd(m);
  const median = (v: number[]) => { if (!v.length) return 0; const a = [...v].sort((x, y) => x - y), h = Math.floor(a.length / 2); return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
  const closedBefore = (m: string) => { const out: string[] = []; const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1);
    for (let i = 1; i <= 6; i++) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); const k = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`; if (`${k}-01` >= IMPORT_START && !isOpen(k)) out.push(k); } return out; };
  const dm = (iso: string) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "—";
  // ---- previsão de caixa (src/lib/previsao.ts) ----
  const pin: PV.PInput = useMemo(() => {
    const cardAcc = accs.find((a) => a.type === "CREDIT" && (a.bill_due_day || a.pluggy_due_date));
    const banks = accs.filter((a) => a.type !== "CREDIT");
    const ptx: PV.PTx[] = txs.filter((t) => !t.pending).map((t) => { const c = catById[t.category_id ?? ""]; const card = accById[t.account_id]?.type === "CREDIT";
      return { id: t.id, date: t.date, desc: t.description, amount: t.amount, card, cat: c?.name ?? "", kind: c?.kind ?? "none", fatura: !card && isFatura(t), carry: isCarry(t) }; });
    return { txs: ptx, bankBalance: banks.length && banks.every((a) => a.balance !== null) ? banks.reduce((s, a) => s + Number(a.balance), 0) : null,
      balanceStart: BALANCE_START, importStart: IMPORT_START, dueDay: cardAcc ? cardAcc.bill_due_day ?? Number(cardAcc.pluggy_due_date!.slice(8, 10)) : null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs, accs, cats, BALANCE_START, IMPORT_START]);
  // O mês da previsão é o da última data da conta corrente, se ele ainda está aberto.
  const openM = lastBankDay && isOpen(lastBankDay.slice(0, 7)) ? lastBankDay.slice(0, 7) : "";
  const fc = useMemo(() => (openM ? PV.forecastMonth(pin, openM, lastBankDay) : null), [pin, openM, lastBankDay]);
  const baseM = openM || (lastBankDay ? lastBankDay.slice(0, 7) : thisMonth());
  const saldoBase = fc ? fc.fim : lastBankDay ? PV.forecastMonth(pin, baseM, PV.monthEnd(baseM)).fim : 0;
  useEffect(() => {
    if (!fc || !me) return;
    sb.from("previsoes").upsert({ mes: fc.month, corte: fc.cut, entrou: +fc.entrouPrev.toFixed(2), saiu: +fc.saiuPrev.toFixed(2), saldo_fim: +fc.fim.toFixed(2),
      aperto_de: PV.dateOf(fc.month, fc.aperto.from), aperto_ate: PV.dateOf(fc.month, fc.aperto.to) }, { onConflict: "user_id,mes,corte", ignoreDuplicates: true }).then(() => null, () => null);
  }, [fc, me, sb]);
  const ruleMap = useMemo(() => new Map(rules.map((r) => [r.pattern, r.category_id])), [rules]);
  const catByName = useMemo(() => Object.fromEntries(cats.map((c) => [c.name, c])), [cats]);
  const suggest = (t: Tx): Cat | undefined => {
    const byRule = ruleMap.get(normalize(t.description));
    if (byRule && catById[byRule]) return catById[byRule];
    const name = suggestName(t.pluggy_category);
    return name ? catByName[name] : undefined;
  };
  const suggested = inbox.map((t) => [t, suggest(t)] as const).filter((x): x is readonly [Tx, Cat] => !!x[1]);

  async function acceptAll() {
    if (!suggested.length) return;
    setBusy(true);
    const groups = new Map<string, string[]>();
    suggested.forEach(([t, c]) => groups.set(c.id, [...(groups.get(c.id) ?? []), t.id]));
    setTxs((p) => p.map((x) => { const c = suggested.find(([t]) => t.id === x.id)?.[1]; return c ? { ...x, category_id: c.id, auto: true } : x; }));
    for (const [catId, ids] of groups) {
      const { error } = await sb.from("transactions").update({ category_id: catId, auto: true }).in("id", ids);
      if (error) { setMsg({ t: error.message, err: true }); break; }
    }
    setMsg({ t: `${suggested.length} lançamento(s) classificados pelas sugestões. Você pode revisar em Lançamentos.` });
    setLast({ ids: suggested.map(([t]) => t.id), name: "sugestões" });
    setBusy(false);
  }

  async function categorize(t: Tx, cat: Cat) {
    let ids = [t.id];
    if (similar) {
      const key = normalize(t.description);
      ids = inbox.filter((x) => normalize(x.description) === key && Math.sign(x.amount) === Math.sign(t.amount)).map((x) => x.id);
      if (key) {
        setRules((p) => [...p.filter((r) => r.pattern !== key), { pattern: key, category_id: cat.id }]);
        await sb.from("rules").upsert({ pattern: key, category_id: cat.id });
      }
    }
    setTxs((p) => p.map((x) => (ids.includes(x.id) ? { ...x, category_id: cat.id, auto: false } : x)));
    setLast({ ids, name: cat.name });
    const { error } = await sb.from("transactions").update({ category_id: cat.id, auto: false }).in("id", ids);
    if (error) setMsg({ t: error.message, err: true });
  }

  const isXferCat = (id: string | null | undefined) => catById[id ?? ""]?.kind === "ignore";
  const xferCat = () => cats.find((c) => c.name === "Transferência entre contas") ?? cats.find((c) => c.kind === "ignore");
  const daysApart = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 864e5;
  // Lançamento da outra conta com o mesmo valor e sinal oposto, em até 5 dias.
  const counterpart = (t: Tx, accId?: string) => txs.filter((x) => x.id !== t.id && x.account_id !== t.account_id && (!accId || x.account_id === accId)
    && Math.abs(x.amount + t.amount) < 0.005 && daysApart(x.date, t.date) <= 5
    && (x.transfer_with === null || x.transfer_with === undefined || x.transfer_with === "" || x.transfer_with === t.account_id))
    .sort((a, b) => daysApart(a.date, t.date) - daysApart(b.date, t.date))[0];
  const guessTarget = (t: Tx) => t.transfer_with || counterpart(t)?.account_id || (/invest|aplica|resgate|tesouro|cdb/i.test(`${t.pluggy_category} ${t.description}`) ? "INVEST" : "");

  async function linkTransfer(t: Tx, target: string, catId?: string) {
    const cat = catId && isXferCat(catId) ? catId : isXferCat(t.category_id) ? t.category_id! : xferCat()?.id;
    if (!cat) return;
    const updates: { id: string; category_id: string | null; transfer_with: string | null }[] = [];
    // desfaz o vínculo antigo do outro lado
    const prev = t.transfer_with && t.transfer_with !== "INVEST" && t.transfer_with !== "OUT" ? counterpart(t, t.transfer_with) : undefined;
    if (prev && prev.transfer_with === t.account_id && prev.account_id !== target) updates.push({ id: prev.id, category_id: prev.category_id, transfer_with: null });
    updates.push({ id: t.id, category_id: cat, transfer_with: target || null });
    let note = "";
    if (target && target !== "INVEST" && target !== "OUT") {
      const other = counterpart(t, target);
      if (other) { updates.push({ id: other.id, category_id: cat, transfer_with: t.account_id }); note = ` A ${t.amount < 0 ? "entrada" : "saída"} de ${brl(Math.abs(t.amount))} em ${accLabel(target)} (${day(other.date)}) foi ligada a este lançamento.`; }
      else note = ` Ainda não há ${t.amount < 0 ? "entrada" : "saída"} de ${brl(Math.abs(t.amount))} em ${accLabel(target)}; quando o banco mandar, é só escolher a conta de novo.`;
    }
    setTxs((p) => p.map((x) => { const u = updates.find((y) => y.id === x.id); return u ? { ...x, ...u, auto: false } : x; }));
    for (const u of updates) {
      const { error } = await sb.from("transactions").update({ category_id: u.category_id, transfer_with: u.transfer_with, auto: false }).eq("id", u.id);
      if (error) { setMsg({ t: error.message, err: true }); return; }
    }
    setMsg({ t: (target === "INVEST" ? "Transferência ligada aos Investimentos." : target === "OUT" ? "Transferência para uma conta fora do app." : target ? `Transferência ${t.amount < 0 ? "para" : "de"} ${accLabel(target)}.` : "Conta da transferência removida.") + note });
  }

  function XferTo({ t, value, onPick }: { t: Tx; value: string; onPick: (v: string) => void }) {
    return (<select className="xto" aria-label={t.amount < 0 ? "Enviado para qual conta" : "Recebido de qual conta"} value={value} onChange={(e) => onPick(e.target.value)}>
      <option value="">{t.amount < 0 ? "↔ Enviado para qual conta?" : "↔ Recebido de qual conta?"}</option>
      {accs.filter((a) => a.id !== t.account_id).map((a) => <option key={a.id} value={a.id}>{t.amount < 0 ? "Para " : "De "}{accLabel(a.id)}</option>)}
      <option value="INVEST">{t.amount < 0 ? "Para " : "De "}Investimentos</option>
      <option value="OUT">Conta fora do app</option>
    </select>);
  }

  async function undo() {
    if (!last) return;
    setTxs((p) => p.map((x) => (last.ids.includes(x.id) ? { ...x, category_id: null } : x)));
    await sb.from("transactions").update({ category_id: null }).in("id", last.ids);
    setLast(null);
  }

  async function setCategory(id: string, catId: string) {
    const keep = isXferCat(catId);
    setTxs((p) => p.map((x) => (x.id === id ? { ...x, category_id: catId || null, auto: false, transfer_with: keep ? x.transfer_with : null } : x)));
    await sb.from("transactions").update({ category_id: catId || null, auto: false, ...(keep ? {} : { transfer_with: null }) }).eq("id", id);
  }

  async function syncNow() {
    setBusy(true); setMsg(null);
    try { const r = await api("/api/sync", "POST"); setMsg({ t: r.added ? `${r.added} lançamento(s) novo(s).` : "Tudo em dia, nada novo." }); await load(); }
    catch (e) { setMsg({ t: (e as Error).message, err: true }); }
    setBusy(false);
  }

  async function saveItem(itemId: string) {
    setBusy(true); setMsg({ t: "Conectado. Buscando seus lançamentos, isso pode levar um minuto…" });
    try { const r = await api("/api/pluggy/items", "POST", { itemId }); setMsg({ t: `Pronto: ${r.added} lançamento(s) importado(s).` }); setManualId(""); await load(); }
    catch (e) { setMsg({ t: (e as Error).message, err: true }); }
    setBusy(false);
  }

  async function openConnect() {
    setMsg(null);
    try { const r = await api("/api/pluggy/connect-token", "POST", {}); setToken(r.token); }
    catch (e) { setMsg({ t: (e as Error).message, err: true }); }
  }

  async function removeItem(id: string) {
    if (!window.confirm("Remover esta conexão e os lançamentos dela?")) return;
    try { await api("/api/pluggy/items", "DELETE", { itemId: id }); await load(); }
    catch (e) { setMsg({ t: (e as Error).message, err: true }); }
  }

  async function addCat(e: React.FormEvent) {
    e.preventDefault();
    if (!newCat.name.trim()) return;
    const { error } = await sb.from("categories").insert({ ...newCat, name: newCat.name.trim() });
    if (error) setMsg({ t: error.code === "23505" ? "Já existe uma categoria com esse nome." : error.message, err: true });
    else { setNewCat({ ...newCat, name: "" }); await load(); }
  }

  async function delCat(c: Cat) {
    if (!window.confirm(`Apagar a categoria "${c.name}"? Os lançamentos dela voltam para "A classificar".`)) return;
    await sb.from("categories").delete().eq("id", c.id);
    await load();
  }

  const lastSync = items.map((i) => i.last_sync).filter(Boolean).sort().pop();

  function Inbox() {
    if (!items.length && !txs.length) return (<>
      <h1>Bem-vindo{prof ? `, ${prof.first_name}` : ""}</h1>
      {isOfx ? <>
        <p className="sub">Comece importando o extrato da conta e a fatura do cartão em arquivo OFX. Os lançamentos vão aparecer aqui para você dizer para que foi cada um.</p>
        <button className="btn" onClick={() => setView("acc")}>Importar meu primeiro arquivo</button>
      </> : <>
        <p className="sub">Comece conectando seu banco. Os lançamentos da conta e do cartão vão aparecer aqui para você classificar.</p>
        <button className="btn" onClick={() => setView("set")}>Conectar meu banco</button>
      </>}
    </>);
    const undoBtn = last && <button className="link" onClick={undo}>Desfazer &quot;{last.name}&quot;</button>;
    if (!inbox.length) return (<>
      <h1>Tudo classificado</h1>
      <p className="sub">Nenhum lançamento esperando. {undoBtn}</p>
      <div className="empty">Os lançamentos novos chegam do banco todo dia de manhã. Você também pode tocar em &quot;Atualizar&quot; lá em cima.</div>
    </>);
    const t = inbox[0];
    const sug = suggest(t);
    const pay: [string, Cat[]] = ["A pagar (despesas)", cats.filter((c) => c.kind === "expense")];
    const rec: [string, Cat[]] = ["A receber (receitas)", cats.filter((c) => c.kind === "income")];
    const ign: [string, Cat[]] = ["Não conta no resumo", cats.filter((c) => c.kind === "ignore")];
    const groups = t.amount < 0 ? [pay, rec, ign] : [rec, pay, ign];
    return (<>
      <h1>Para que foi isso?</h1>
      <p className="sub">{inbox.length} lançamento{inbox.length > 1 ? "s" : ""} esperando categoria. {undoBtn}</p>
      {suggested.length > 1 && (
        <div className="card row">
          <span><b>{suggested.length}</b> têm sugestão automática.</span>
          <button className="btn" onClick={acceptAll} disabled={busy}>Aceitar todas as sugestões</button>
        </div>)}
      <article className="tx" key={t.id}>
        <span className="tag">{t.pending && <i className="pend">pendente</i>}{day(t.date)} · {accLabel(t.account_id)}{t.pluggy_category ? ` · banco diz: ${ptCategory(t.pluggy_category)}` : ""}</span>
        <div className="desc">{t.description}</div>
        <div className={`amt ${t.amount < 0 ? "neg" : "pos"}`}>{brl(t.amount)}</div>
        {sug && (
          <button className="sugbtn" onClick={() => { if (sug.kind === "ignore" && pick !== sug.id) { setPick(sug.id); setPickTo(guessTarget(t)); } else { categorize(t, sug); if (sug.kind === "ignore") linkTransfer(t, pickTo, sug.id); setPick(""); setPickTo(""); } }}>
            <span className="dot" style={{ background: sug.color }} />
            <span className="grow">{sug.name}<small>Sugerido · toque para aceitar</small></span>
            <span aria-hidden>✓</span>
          </button>)}
        <form className="pick" onSubmit={(e) => { e.preventDefault(); const c = catById[pick]; if (c) { categorize(t, c); if (c.kind === "ignore") linkTransfer(t, pickTo, c.id); setPick(""); setPickTo(""); } }}>
          <select aria-label="Escolher categoria" value={pick} onChange={(e) => { setPick(e.target.value); if (isXferCat(e.target.value)) setPickTo(guessTarget(t)); }}>
            <option value="">{sug ? "Ou escolha outra categoria…" : "Escolha a categoria…"}</option>
            {groups.map(([label, list]) => list.length > 0 && (
              <optgroup key={label} label={label}>
                {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>))}
          </select>
          {isXferCat(pick) && <XferTo t={t} value={pickTo} onPick={setPickTo} />}
          <button className="btn" disabled={!pick}>Confirmar</button>
        </form>
        <label className="check"><input type="checkbox" checked={similar} onChange={(e) => setSimilar(e.target.checked)} />Usar a mesma categoria para lançamentos parecidos, agora e nos próximos</label>
      </article>
      {sug && <p className="tag hide-touch">Atalho: Enter aceita a sugestão.</p>}
    </>);
  }

  function Scope() {
    const opts: [typeof scope, string][] = [["all", "Tudo"], ["bank", "Conta corrente"], ["card", "Cartão de crédito"]];
    return (
      <div className="seg" role="group" aria-label="Mostrar">
        {opts.map(([v, l]) => <button key={v} aria-pressed={scope === v} onClick={() => { setScope(v); setAccFilter("all"); }}>{l}</button>)}
      </div>);
  }

  function Breakdown({ rows, total, same }: { rows: Tx[]; total: number; same?: (t: Tx) => boolean }) {
    const by: Record<string, number> = {};
    rows.forEach((t) => { const k = t.category_id ?? "none"; by[k] = (by[k] || 0) - t.amount; });
    const arr = Object.entries(by).sort((a, b) => b[1] - a[1]);
    const max = arr[0]?.[1] || 1;
    // "O seu normal": mediana dos meses fechados anteriores (até 6). Só aparece em mês fechado.
    const hist = same && !isOpen(month) ? closedBefore(month) : [];
    const normal = (k: string) => median(hist.map((m) => txs.filter((t) => t.date.startsWith(m) && t.amount < 0 && (t.category_id ?? "none") === k && same!(t)).reduce((s, t) => s - t.amount, 0)));
    if (!arr.length) return <div className="empty">Sem gastos neste mês.</div>;
    return (<>{arr.map(([k, v]) => { const c = catById[k]; const n = hist.length ? normal(k) : null; return (
      <div className="bar" key={k}>
        <div className="row"><span>{c?.name ?? "Sem categoria"}</span><b className="val">{brl(-v)} · {Math.round((v / (total || 1)) * 100)}%</b></div>
        <div className="t"><div className="f" style={{ width: `${(v / max) * 100}%`, background: c?.color ?? "#c3cad2" }} /></div>
        {n !== null && <div className="tag">o seu normal: <span className={`val${v > n + 0.005 ? " neg" : ""}`}>{brl(n ? -n : 0)}</span></div>}
      </div>); })}
      {same && <p className="src">{isOpen(month) ? "Mês aberto: o seu normal só aparece ao lado quando o mês fechar." : hist.length ? `O seu normal é o valor do meio dos ${hist.length} ${hist.length > 1 ? "meses fechados anteriores" : "mês fechado anterior"} (até 6). Vermelho: acima do normal.` : "Sem histórico de meses fechados para comparar."}</p>}
    </>);
  }

  function MonthPick() {
    const list: string[] = [];
    for (let m = thisMonth(); m >= IMPORT_START.slice(0, 7); m = shiftMonth(m, -1)) list.push(m);
    if (!list.includes(month)) list.push(month);
    return (<select className="mpick" aria-label="Mês" value={month} onChange={(e) => { setMonth(e.target.value); setCalDay(0); }}>
      {list.map((m) => <option key={m} value={m}>{monthName(m).replace(/^./, (c) => c.toUpperCase())}{m === thisMonth() && isOpen(m) ? " (aberto)" : ""}</option>)}
    </select>);
  }

  // Gasto do cartão por dia de compra (regras.md: "gasto" é por compra; fatura paga e saldo em atraso ficam fora).
  function CardCalendar() {
    const rows = txs.filter((t) => t.date.startsWith(month) && isCard(t) && t.amount < 0 && !isCarry(t) && catById[t.category_id ?? ""]?.kind !== "ignore");
    const y = Number(month.slice(0, 4)), mo = Number(month.slice(5)) - 1;
    const days = new Date(y, mo + 1, 0).getDate();
    const lead = (new Date(y, mo, 1).getDay() + 6) % 7; // semana começa na segunda
    const byDay = new Map<number, Tx[]>();
    rows.forEach((t) => { const d = Number(t.date.slice(8, 10)); byDay.set(d, [...(byDay.get(d) ?? []), t]); });
    const total = rows.reduce((s, t) => s + t.amount, 0);
    const lastCard = txs.filter(isCard).reduce((m, t) => (t.date > m ? t.date : m), "");
    const topCat = (l: Tx[]) => { const by: Record<string, number> = {}; l.forEach((t) => { const k = t.category_id ?? "none"; by[k] = (by[k] || 0) - t.amount; }); const k = Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0]; return k && k !== "none" ? catById[k]?.name ?? "" : "A classificar"; };
    const [open, setOpen] = [calDay, setCalDay];
    const sel = open ? byDay.get(open) ?? [] : [];
    return (<section className="panel" style={{ marginTop: 12 }}>
      <div className="row"><span className="sec">Cartão de crédito dia a dia</span><b className="val neg">{brl(total)}</b></div>
      <div className="cal-g" role="grid" aria-label="Gasto do cartão por dia">
        {["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((d) => <span key={d} className="cal-h">{d}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
        {Array.from({ length: days }, (_, i) => i + 1).map((d) => { const l = byDay.get(d) ?? []; const v = l.reduce((s, t) => s + t.amount, 0); return (
          <button key={d} className={`cal-d${l.length ? " has" : ""}${open === d ? " on" : ""}`} onClick={() => setOpen(open === d ? 0 : d)} disabled={!l.length} aria-label={`Dia ${d}: ${l.length ? brl(v) : "sem gasto"}`}>
            <span className="cal-n">{d}</span>
            {l.length > 0 && <><span className="cal-v">{brl(v)}</span><span className="cal-c">{topCat(l)}</span></>}
          </button>); })}
      </div>
      {open > 0 && sel.length > 0 && (<ul className="list" style={{ marginTop: 10 }}>
        {sel.map((t) => <li key={t.id}><span className="d">{t.description}<span className="tag"> · {catById[t.category_id ?? ""]?.name ?? "A classificar"}</span></span><span className="v neg">{brl(t.amount)}</span></li>)}
      </ul>)}
      <p className="src">{rows.length ? "Toque num dia para ver as compras. Cada dia mostra o total e a categoria principal." : `Nenhuma compra no cartão neste mês${lastCard && lastCard < `${month}-01` ? `: o banco mandou compras do cartão só até ${dm(lastCard)}` : ""}.`} Fonte: {srcName} · {rows.length} compras · data da compra; fatura paga e atraso ficam fora.</p>
    </section>);
  }

  function Summary() {
    const m = txs.filter((t) => t.date.startsWith(month) && catById[t.category_id ?? ""]?.kind !== "ignore" && !isCarry(t) && inScope(t));
    const inc = m.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const outs = m.filter((t) => t.amount < 0);
    const bankOut = outs.filter((t) => !isCard(t)), cardOut = outs.filter(isCard);
    const sum = (r: Tx[]) => r.reduce((s, t) => s - t.amount, 0);
    const out = sum(outs);
    return (<>
      <div className="row"><h1 style={{ margin: 0 }}>Categorias de {monthName(month).split(" ")[0]}</h1><MonthPick /></div>
      <div className="filters"><Scope /></div>
      <div className="cards3">
        <div><span>Entrou</span><b className="pos">{brl(inc)}</b></div>
        {scope !== "card" && <div><span>Gasto na conta</span><b className="neg">{brl(-sum(bankOut))}</b></div>}
        {scope !== "bank" && <div><span>Gasto no cartão</span><b className="neg">{brl(-sum(cardOut))}</b></div>}
        {scope !== "all" && <div><span>Saldo</span><b>{brl(inc - out)}</b></div>}
      </div>
      <p className="tag">Gasto por compra: o cartão conta na data da compra; fatura paga, transferências e rendimentos ficam fora.</p>
      {scope !== "bank" && CardCalendar()}
      {scope === "all" ? (
        <div className="grid2" style={{ marginTop: 12 }}>
          <section className="panel"><div className="row"><h2 style={{ margin: 0 }}>Conta corrente</h2><b className="neg">{brl(-sum(bankOut))}</b></div><Breakdown rows={bankOut} total={sum(bankOut)} same={(t) => !isCard(t) && catById[t.category_id ?? ""]?.kind !== "ignore" && !isCarry(t)} /></section>
          <section className="panel"><div className="row"><h2 style={{ margin: 0 }}>Cartão de crédito</h2><b className="neg">{brl(-sum(cardOut))}</b></div><Breakdown rows={cardOut} total={sum(cardOut)} same={(t) => isCard(t) && catById[t.category_id ?? ""]?.kind !== "ignore" && !isCarry(t)} /></section>
        </div>
      ) : (<>
        <h2>Gastos por categoria</h2>
        <Breakdown rows={outs} total={out} same={(t) => inScope(t) && catById[t.category_id ?? ""]?.kind !== "ignore" && !isCarry(t)} />
      </>)}
    </>);
  }

  function Home() {
    if (!items.length && !txs.length) return Inbox();
    const months: string[] = [];
    { const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1); for (let i = 5; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); months.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`); } }
    const counts = (t: Tx) => catById[t.category_id ?? ""]?.kind !== "ignore" && !isCarry(t);
    const stats = months.map((m) => {
      const r = txs.filter((t) => t.date.startsWith(m) && isCash(t));
      return { m, open: isOpen(m), inc: r.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0), out: r.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0) };
    });
    const cur = stats[5], prev = stats[4];
    const maxV = Math.max(1, ...stats.flatMap((s) => [s.inc, s.out]));
    const delta = !cur.open && !prev.open && prev.out && `${prev.m}-01` >= IMPORT_START ? Math.round(((cur.out - prev.out) / prev.out) * 100) : null;
    const banks = accs.filter((a) => a.type !== "CREDIT");
    const cards = accs.filter((a) => a.type === "CREDIT");
    const total = banks.reduce((s, a) => s + (Number(a.balance) || 0), 0);
    const by: Record<string, number> = {};
    txs.filter((t) => t.date.startsWith(month) && t.amount < 0 && counts(t)).forEach((t) => { const k = t.category_id ?? "none"; by[k] = (by[k] || 0) - t.amount; });
    const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const short = (m: string) => monthName(m).split(" ")[0].slice(0, 3);
    const nCash = txs.filter((t) => t.date.startsWith(month) && isCash(t)).length;
    const mLabel = monthName(month).split(" ")[0].replace(/^./, (c) => c.toUpperCase());
    const prevName = monthName(prev.m).split(" ")[0];
    const cmp = !cur.open && !prev.open && `${prev.m}-01` >= IMPORT_START;
    const sobra = cur.inc - cur.out, sobraPrev = prev.inc - prev.out;
    const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : null);
    const upTo = lastBankDay < monthEnd(month) ? lastBankDay : monthEnd(month);
    // saldo da conta corrente no começo e no fim do mês (controlado a partir de novembro/2026)
    const bt = txs.filter((t) => bankIds.has(t.account_id));
    const since = (d: string) => bt.filter((t) => t.date >= d).reduce((s, t) => s + t.amount, 0);
    const startD = `${month}-01`, endD = `${shiftMonth(month, 1)}-01`;
    const tracked = startD >= BALANCE_START;
    const opening = total - since(startD), closing = total - since(endD);
    const cardMonth = txs.filter((t) => t.date.startsWith(month) && isCard(t) && t.amount < 0 && counts(t)).reduce((s, t) => s + t.amount, 0);
    const cardPrev = txs.filter((t) => t.date.startsWith(prev.m) && isCard(t) && t.amount < 0 && counts(t)).reduce((s, t) => s + t.amount, 0);
    const headline = cur.open
      ? `${mLabel} até ${dm(upTo)}: ${sobra >= 0 ? "sobraram" : "faltaram"} ${brl(Math.abs(sobra))} na conta`
      : `${mLabel} fechou com ${sobra >= 0 ? "sobra" : "falta"} de ${brl(Math.abs(sobra))} na conta`;
    const topCat = top[0] ? catById[top[0][0]]?.name ?? "Sem categoria" : "";
    const peak = stats.filter((x) => `${x.m}-01` >= IMPORT_START).sort((x, y) => y.out - x.out)[0];
    const Delta = ({ a, b, inverse }: { a: number; b: number; inverse?: boolean }) => { const d = pct(Math.abs(a), Math.abs(b)); if (d === null) return <span className="kpi-c">sem mês anterior</span>; const bad = inverse ? d > 0 : d < 0; return <span className={`kpi-c ${bad ? "neg" : "pos"}`}>{d > 0 ? "▲" : d < 0 ? "▼" : "="} {d > 0 ? "+" : ""}{d}% vs. {prevName}</span>; };
    const invTotal = invs.filter((v) => v.status !== "TOTAL_WITHDRAWAL").reduce((s, v) => s + (v.balance ?? 0), 0);
    const cardDebt = cards.reduce((s, a) => s + Math.abs(Number(a.balance) || 0), 0);
    return (<>
      <div className="dash-top">
        <div><span className="sec">O mês · caixa da conta corrente</span><h1 className="dash-h">{headline}</h1></div>
        <div className="dash-f"><MonthPick /><span className="tag">{cur.open ? `aberto · dados até ${dm(upTo)}` : "fechado"}</span></div>
      </div>
      {inbox.length > 0 && (
        <div className="dash-alert row">
          <span><b>{inbox.length}</b> lançamento{inbox.length > 1 ? "s" : ""} sem categoria{suggested.length ? `, ${suggested.length} com sugestão` : ""}: os números abaixo ficam mais certos quando você classifica.</span>
          <button className="btn" onClick={() => setView("inbox")}>Classificar</button>
        </div>)}
      <section className="kpis" aria-label="Indicadores do mês">
        <div className="kpi hero">
          <span className="kpi-l">Sobrou na conta</span>
          <b className={`kpi-v ${sobra < 0 ? "neg" : "pos"}`}>{brl(sobra)}</b>
          {cmp ? <span className={`kpi-c ${sobra >= sobraPrev ? "pos" : "neg"}`}>{sobra >= sobraPrev ? "▲" : "▼"} {brl(sobra - sobraPrev)} vs. {prevName}</span> : <span className="kpi-c">{cur.open ? "mês aberto: sem comparação" : "sem mês anterior"}</span>}
        </div>
        <div className="kpi">
          <span className="kpi-l">Entrou na conta</span>
          <b className="kpi-v pos">{brl(cur.inc)}</b>
          {cmp ? <Delta a={cur.inc} b={prev.inc} /> : <span className="kpi-c">{cur.open ? "parcial" : "sem mês anterior"}</span>}
        </div>
        <div className="kpi">
          <span className="kpi-l">Saiu da conta</span>
          <b className="kpi-v neg">{brl(-cur.out)}</b>
          {cmp ? <Delta a={cur.out} b={prev.out} inverse /> : <span className="kpi-c">{cur.open ? "parcial" : "sem mês anterior"}</span>}
        </div>
        <div className="kpi">
          <span className="kpi-l">{tracked ? (cur.open ? "Saldo da conta hoje" : "Saldo no fim do mês") : "Saldo da conta"}</span>
          <b className={`kpi-v ${tracked && closing < 0 ? "neg" : ""}`}>{tracked ? brl(closing) : "—"}</b>
          <span className="kpi-c">{tracked ? `começou o mês com ${brl(opening)}` : "controlado a partir de novembro/2026"}</span>
        </div>
        <div className="kpi">
          <span className="kpi-l">Gasto no cartão (por compra)</span>
          <b className="kpi-v neg">{brl(cardMonth)}</b>
          {cmp ? <Delta a={cardMonth} b={cardPrev} inverse /> : <span className="kpi-c">{cur.open ? "parcial" : "sem mês anterior"}</span>}
        </div>
      </section>
      <p className="src">Fatura paga conta como saída da conta; transferências entre suas contas, investimentos e rendimentos ficam fora. Fonte: {srcName} · {nCash} lançamentos · até {dm(upTo)}.</p>

      {fc && month === fc.month && Forecast(fc)}

      <div className="g64">
        <section className="panel">
          <span className="sec">Entrou e saiu da conta, 6 meses</span>
          <h3 className="dash-t">{peak ? `Maior saída: ${monthName(peak.m).split(" ")[0]}, ${brl(-peak.out)}` : "Sem dados nos últimos meses"}</h3>
          <div className="chart" role="img" aria-label="Entradas e saídas dos últimos 6 meses">
            {stats.map((x) => (
              <div className={`col${x.open ? " open" : ""}`} key={x.m} title={`${monthName(x.m)}${x.open ? " (aberto)" : ""}: entrou ${brl(x.inc)}, saiu ${brl(-x.out)}`}>
                <div className="bars"><i className="in" style={{ height: `${(x.inc / maxV) * 100}%` }} /><i className="out" style={{ height: `${(x.out / maxV) * 100}%` }} /></div>
                <span className={x.m === month ? "now" : ""}>{short(x.m)}</span>
              </div>))}
          </div>
          <div className="legend"><span><i className="in" />Entrou</span><span><i className="out" />Saiu</span><span>Topo: {brl(maxV)}</span>{stats.some((x) => x.open) && <span>Barra clara: mês aberto</span>}</div>
          <p className="src">Antes de {dm(IMPORT_START)}/{IMPORT_START.slice(0, 4)} não há dados importados.</p>
        </section>
        <section className="panel">
          <div className="row"><span className="sec">Onde mais gastou (por compra)</span><button className="link" onClick={() => setView("sum")}>Ver tudo</button></div>
          <h3 className="dash-t">{top.length ? `${topCat} lidera: ${brl(-top[0][1])}` : "Sem gastos neste mês"}</h3>
          {top.map(([k, v]) => { const c = catById[k]; return (
            <div className="bar" key={k}>
              <div className="row"><span>{c?.name ?? "Sem categoria"}</span><b className="val neg">{brl(-v)}</b></div>
              <div className="t"><div className="f" style={{ width: `${(v / top[0][1]) * 100}%`, background: c?.color ?? "#c3cad2" }} /></div>
            </div>); })}
          <p className="src">Cartão na data da compra; fatura paga e transferências ficam fora.</p>
        </section>
      </div>

      <div className="g55 one">
        <section className="panel">
          <span className="sec">Suas contas hoje</span>
          <h3 className="dash-t">Patrimônio: {brl(total + invTotal - cardDebt)}</h3>
          <ul className="list">
            {banks.map((a) => <li key={a.id}><span className="d">Conta · {a.name}</span><span className="v">{brl(Number(a.balance) || 0)}</span></li>)}
            {cards.map((a) => <li key={a.id}><span className="d">Cartão · {a.name}</span><span className="v neg">{brl(-Math.abs(Number(a.balance) || 0))}</span></li>)}
            <li><span className="d">Investimentos</span><span className="v pos">{brl(invTotal)}</span></li>
          </ul>
          <button className="link" onClick={() => setView("acc")}>Ver extratos</button>
          <p className="src">Patrimônio = contas + investimentos − dívida dos cartões, pelos saldos que o banco informa.</p>
        </section>
      </div>
    </>);
  }

  function Forecast(p: PV.Previsao) {
    const ab = p.aberturaReal;
    const st = { negativo: ["neg", "Vai faltar"], pouca: ["amb", "Pouca folga"], folgado: ["pos", "Folgado"], variacao: ["", "Sem saldo informado"] }[p.estado];
    const W = 620, H = 150, pad = 28;
    const vals = [p.abertura, ...p.dias.map((d) => d.saldo)];
    const lo = Math.min(0, ...vals), hi = Math.max(...vals, 1);
    const x = (d: number) => pad + ((d - 0.5) / p.days) * (W - pad - 4), y = (v: number) => 8 + (1 - (v - lo) / (hi - lo || 1)) * (H - 24);
    const pts = (l: PV.Dia[]) => l.map((d) => `${x(d.d).toFixed(1)},${y(d.saldo).toFixed(1)}`).join(" ");
    const real = p.dias.filter((d) => d.real), fut = p.dias.filter((d) => !d.real || d.d === p.c);
    const lista = [...p.eventos.filter((e) => e.tipo !== "ritmo")].sort((a, b) => a.date.localeCompare(b.date));
    const afer = PV.afericao(pin, p.c, PV.shiftM(p.month, -1));
    const lado = (e: number) => (Math.abs(e) < 0.005 ? "acertou" : e > 0 ? "previu a mais" : "previu a menos");
    const pctE = (e: number, r: number) => (r ? `${((e / r) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "always" })}%` : "—");
    const sv = saved.filter((s) => s.mes < p.month).slice(-3);
    const y0 = p.month.slice(0, 4), m0 = Number(p.month.slice(5)) - 1, lead = (new Date(Number(y0), m0, 1).getDay() + 6) % 7;
    const chk = PV.checaFaturas(pin);
    return (<section className="panel pv-p" style={{ marginTop: 14 }}>
      <div className="row"><span className="sec">Como deve fechar · estimado</span>{ab && <span className={`pv-st ${st[0]}`}>{st[1]}</span>}</div>
      <h3 className="dash-t">{ab ? `Deve terminar ${monthName(p.month).split(" ")[0]} com ${brl(p.fim)} na conta` : `Variação estimada desde ${dm(IMPORT_START)}: ${brl(p.fim)}`}</h3>
      <div className="pv-k">
        <div><span>Entrou</span><b className="pos">{brl(p.entrouReal)}</b><small>deve chegar a <b className="pos">{brl(p.entrouPrev)}</b></small></div>
        <div><span>Saiu</span><b className="neg">{brl(-p.saiuReal)}</b><small>deve chegar a <b className="neg">{brl(-p.saiuPrev)}</b></small></div>
        <div><span>Dias que apertam</span><b>{dm(PV.dateOf(p.month, p.aperto.from))} a {dm(PV.dateOf(p.month, p.aperto.to))}</b><small>{ab ? "saldo mais baixo" : "variação mais baixa"}: <b className={ab && p.aperto.saldo < 0 ? "neg" : ""}>{brl(p.aperto.saldo)}</b></small></div>
      </div>
      <svg className="pv-ch" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Saldo da conta dia a dia; o mais baixo é ${brl(p.aperto.saldo)} no dia ${p.aperto.d}`}>
        <rect x={x(p.aperto.from) - 6} y="4" width={x(p.aperto.to) - x(p.aperto.from) + 12} height={H - 20} className="pv-band" />
        {lo < 0 && <line x1={pad} x2={W - 4} y1={y(0)} y2={y(0)} className="pv-zero" />}
        <polyline points={pts(real)} className="pv-real" />
        <polyline points={pts(fut)} className="pv-fut" />
        {p.dias.map((d) => <circle key={d.d} cx={x(d.d)} cy={y(d.saldo)} r={d.d === p.aperto.d ? 4 : 2.2} className={d.real ? "pv-dr" : "pv-df"}><title>{`${dm(d.date)}: ${brl(d.saldo)}${d.real ? "" : " (estimado)"}`}</title></circle>)}
        <text x="2" y={y(hi) + 4} className="pv-ax">{brl(hi).replace(/,\d+$/, "")}</text>
        <text x="2" y={y(lo) + 4} className="pv-ax">{brl(lo).replace(/,\d+$/, "")}</text>
        {[1, 10, 20, p.days].map((d) => <text key={d} x={x(d)} y={H - 2} className="pv-ax" textAnchor="middle">{d}</text>)}
      </svg>
      <div className="legend"><span><i className="pv-lr" />Real até {dm(p.cut)}</span><span><i className="pv-lf" />Estimado</span><span><i className="pv-lb" />Dias que apertam</span></div>
      <p className="src">{p.ritmo.prev > 0 ? `Gastos do dia a dia ${p.pace ? "pelo seu ritmo até agora" : "pelo seu normal (menos de 7 dias no mês)"}: ${brl(-p.ritmo.prev)} no mês. ` : ""}Entradas: só o que já entrou e o que entra todo mês. Compra no cartão sai da conta no vencimento da fatura.</p>
      <details className="pv-d"><summary>O que ainda vai cair ({lista.length})</summary>
        <ul className="list">{lista.map((e, i) => <li key={i}><span className="d">{dm(e.date)} · {e.desc}<span className="tag"> · {e.tipo === "fatura" ? "fatura (estimada pelas compras do ciclo)" : e.tipo === "parcela" ? "parcela" : e.interno ? "entre suas contas" : "todo mês"}</span></span><span className={`v ${e.amount < 0 ? "neg" : "pos"}`}>{brl(e.amount)}</span></li>)}
          {p.naoCaiu.map((it) => <li key={it.key + it.day}><span className="d">dia {it.day} · {it.desc}<span className="tag"> · costuma cair e não caiu; fora da conta</span></span><span className="v">{brl(it.value)}</span></li>)}
        </ul>
      </details>
      <details className="pv-d"><summary>Dia a dia</summary>
        <div className="cal-g">{["seg", "ter", "qua", "qui", "sex", "sáb", "dom"].map((d) => <span key={d} className="cal-h">{d}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`e${i}`} />)}
          {p.dias.map((d) => <div key={d.d} className={`cal-d${d.d >= p.aperto.from && d.d <= p.aperto.to ? " pv-tight" : !d.real ? " pv-est" : ""}`}>
            <span className="cal-n">{d.d}</span>{Math.abs(d.flow) >= 0.005 && <span className={`cal-v ${d.flow > 0 ? "pos" : ""}`}>{brl(d.flow)}</span>}<span className="cal-c">{d.top}</span></div>)}
        </div>
        <p className="src">Rosa: dias que apertam. Amarelo: estimado. Valor: quanto entrou ou saiu da conta no dia.</p>
      </details>
      <details className="pv-d"><summary>Quanto a previsão erra</summary>
        {sv.length > 0 && <p className="tag">Previsões gravadas: {sv.map((s) => { const r = PV.forecastMonth(pin, s.mes, PV.monthEnd(s.mes)); return `${monthName(s.mes).split(" ")[0]} (feita em ${dm(s.corte)}): saída ${brl(-s.saiu)}, real ${brl(-r.saiuReal)}, ${lado(s.saiu - r.saiuReal)}`; }).join(" · ")}</p>}
        {afer.length ? (<div className="pv-t" role="table">
          <div className="pv-r pv-h" role="row"><span>Teste no passado</span><span className="n">Saída prevista</span><span className="n">Real</span><span className="n">Erro</span><span>Lado</span></div>
          {afer.map((a) => { const e = a.prevSai - a.realSai; return <div className="pv-r" role="row" key={a.month}><span>{monthName(a.month).split(" ")[0]} (do dia {a.cutDay})</span><span className="n">{brl(-a.prevSai)}</span><span className="n">{brl(-a.realSai)}</span><span className="n">{brl(Math.abs(e))} · {pctE(e, a.realSai)}</span><span>{lado(e)}</span></div>; })}
        </div>) : <p className="tag">Ainda não há meses fechados para testar.</p>}
        <p className="src">Teste: escondi o resto de cada um dos 3 últimos meses fechados e projetei do mesmo dia de hoje. O erro aparece como é, sem ajuste.</p>
      </details>
      <details className="pv-d"><summary>Como calculei</summary>
        <p className="tag">Conta que se repete (2 dos 3 últimos meses, mesmo dia ± 4): pelo valor de sempre, no dia dela. Parcela: as que restam, lidas de “3/10”. Fatura: soma das compras do ciclo, no vencimento. O resto dos gastos da conta: o ritmo até {dm(p.cut)} esticado até o fim do mês. Pagamento de fatura e rendimento não são gasto nem receita. O seu normal usa {p.hist ? `${p.hist} ${p.hist > 1 ? "meses fechados" : "mês fechado"}` : "nenhum mês fechado (sem histórico)"}.{chk && chk.total ? ` Faturas conferidas: ${chk.ok} de ${chk.total} batem com as compras do ciclo.` : ""}{!pin.dueDay ? " Sem dia de pagamento da fatura: informe em Contas e lançamentos para a fatura entrar na previsão." : ""}</p>
      </details>
      <p className="src">Fonte: {srcName} · conta até {dm(p.cut)} · {ab ? `saldo inicial do mês ${brl(p.abertura)}` : "sem saldo informado"}.</p>
    </section>);
  }

  function Cut() {
    const lista = PV.cancelaveis(pin, baseM);
    const on = (c: PV.Corte) => marked[c.key] ?? !c.seguro;
    const skip = new Set(lista.filter(on).map((c) => c.key));
    const livre = -lista.filter(on).reduce((s, c) => s + (c.anual ? c.value / 12 : c.value), 0);
    const tudo = -lista.reduce((s, c) => s + (c.anual ? c.value / 12 : c.value), 0);
    const cutDate = fc ? fc.cut : PV.monthEnd(baseM);
    const sem = PV.nextMonths(pin, baseM, saldoBase, cutDate, new Set());
    const com = PV.nextMonths(pin, baseM, saldoBase, cutDate, skip);
    const base = fc ?? PV.forecastMonth(pin, baseM, PV.monthEnd(baseM));
    const exc = PV.excessos(pin, base);
    const parc = PV.parcelasAbertas(pin);
    const parcMes = -parc.reduce((s, p) => s + p.value, 0);
    const ab = !!saldoBase && base.aberturaReal;
    const mN = (m: string) => monthName(m).split(" ")[0].replace(/^./, (c) => c.toUpperCase());
    return (<>
      <div className="row"><h1 style={{ margin: 0 }}>O que dá para cortar</h1><span className="tag">a partir de {mN(PV.shiftM(baseM, 1))}</span></div>
      <div className="g55">
        <section className="panel">
          <span className="sec">Dá para cancelar · gasto por compra</span>
          <h3 className="dash-t">{lista.length ? `Marcados liberam ${brl(livre)} por mês` : "Nada que se resolva cancelando"}</h3>
          <ul className="list">{lista.map((c) => <li key={c.key + c.day}>
            <label className="pv-c"><input type="checkbox" checked={on(c)} onChange={(e) => toggleCut(c.key, e.target.checked)} /><span className="d">{c.desc}<span className="tag"> · {c.cat} · {c.card ? "cartão" : "conta"}{c.anual ? ` · anual, mês ${c.anual}` : ` · ${c.months} meses`}</span></span></label>
            <span className="v neg">{brl(c.value)}</span></li>)}</ul>
          <p className="src">Assinaturas, Lazer e Seguros que se repetem. Seguro vem desmarcado. Aluguel, escola, saúde, financiamento e imposto nunca entram.</p>
        </section>
        <section className="panel">
          <span className="sec">Acima do seu normal · gasto do dia a dia</span>
          <h3 className="dash-t">{exc.length ? `${exc[0].cat}: ${brl(-exc[0].excesso)} acima` : base.open && !base.pace ? "Menos de 7 dias no mês: cedo para comparar" : "Nada acima do normal"}</h3>
          <ul className="list">{exc.slice(0, 5).map((e) => <li key={e.cat}><span className="d">{e.cat || "A classificar"}<span className="tag"> · {base.open ? "deve fechar em" : "fechou em"} {brl(-e.valor)}; normal {brl(-e.normal)}</span></span><span className="v neg">{brl(-e.excesso)}</span></li>)}</ul>
          {exc.length > 0 && tudo > 0 && <p className="tag">O excesso de {exc[0].cat} é {(exc[0].excesso / tudo).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} vezes tudo o que dá para cancelar.</p>}
          <p className="src">Não se marca “gastar menos”: fica à vista para não parecer que cancelar resolve tudo.{base.open ? " Mês aberto: pelo ritmo esticado." : ""}</p>
        </section>
      </div>
      <section className="panel" style={{ marginTop: 14 }}>
        <span className="sec">Próximos 3 meses · estimado</span>
        <h3 className="dash-t">{ab ? `Em ${mN(sem[2].month).toLowerCase()}: ${brl(sem[2].fim)} sem corte, ${brl(com[2].fim)} com o corte` : `Variação em 3 meses: ${brl(sem[2].fim - saldoBase)} sem corte, ${brl(com[2].fim - saldoBase)} com o corte`}</h3>
        <div className="pv-t" role="table">
          <div className="pv-r pv-h" role="row"><span>Mês</span><span className="n">Entra</span><span className="n">Sai</span><span className="n">Fatura</span><span className="n">{ab ? "Saldo no fim" : "Variação"}</span><span className="n">Com o corte</span></div>
          {sem.map((x, i) => <div className="pv-r" role="row" key={x.month}><span>{mN(x.month)}</span><span className="n pos">{brl(x.entra)}</span><span className="n neg">{brl(-x.sai)}</span><span className="n neg">{brl(x.fatura)}</span>
            <span className={`n ${ab && x.menor < 0 ? "neg" : ""}`}>{brl(ab ? x.fim : x.fim - saldoBase)}</span><span className="n">{brl(ab ? com[i].fim : com[i].fim - saldoBase)}</span></div>)}
        </div>
        {ab && sem.some((x) => x.menor < 0) && <p className="tag neg">A conta fica negativa em {sem.filter((x) => x.menor < 0).map((x) => `${mN(x.month)} (dia ${x.menorDia})`).join(", ")}.{com.every((x) => x.menor >= 0) ? " Com o corte, não." : parcMes > livre ? " Cortar não basta: as parcelas pesam mais." : ""}</p>}
        <p className="src">Entra: só o que entra todo mês. Sai: contas no dia, parcelas que restam, fatura pelo ciclo e o dia a dia pelo seu normal. Quanto mais longe, menos confiável.</p>
      </section>
      <section className="panel" style={{ marginTop: 14 }}>
        <span className="sec">Parcelas em aberto</span>
        <h3 className="dash-t">{parc.length ? `Faltam ${brl(parc.reduce((s, p) => s + p.total, 0))} em ${parc.length} compra${parc.length > 1 ? "s" : ""}` : "Nenhuma parcela em aberto"}</h3>
        <ul className="list">{parc.map((p) => <li key={p.key}><span className="d">{p.desc}<span className="tag"> · {p.k}/{p.n} · {brl(p.value)} por mês até {mN(p.ate).toLowerCase()}/{p.ate.slice(0, 4)}</span></span><span className="v neg">{brl(p.total)}</span></li>)}</ul>
        <p className="src">Lidas de “Parcela 3/10” na descrição: o que falta se lê, não se estima.</p>
      </section>
    </>);
  }

  async function saveDueDay(a: Acc, v: string) {
    const n = v ? Math.min(31, Math.max(1, Number(v))) : null;
    const { error } = await sb.from("accounts").update({ bill_due_day: n }).eq("id", a.id);
    if (error) setMsg({ t: error.message, err: true });
    else { setAccs((l) => l.map((x) => (x.id === a.id ? { ...x, bill_due_day: n } : x))); setMsg({ t: n ? `Pagamento da fatura ${a.name}: todo dia ${n}.` : "Data de pagamento removida." }); }
  }

  function Accounts() {
    const start = `${month}-01`;
    const nx = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 1);
    const end = `${nx.getFullYear()}-${String(nx.getMonth() + 1).padStart(2, "0")}-01`;
    const tracked = start >= BALANCE_START;
    const isXfer = (t: Tx) => catById[t.category_id ?? ""]?.kind === "ignore" || (t.transfer_with !== null && t.transfer_with !== undefined);
    const sum = (l: Tx[]) => l.reduce((s, t) => s + t.amount, 0);
    const invNow = invs.filter((v) => v.status !== "TOTAL_WITHDRAWAL").reduce((s, v) => s + (v.balance ?? 0), 0);
    type Ledger = { id: string; group: string; name: string; now: number; moves: Tx[] };
    const ledgers: Ledger[] = [
      ...accs.filter((x) => x.type !== "CREDIT").map((x) => ({ id: x.id, group: "Conta corrente", name: x.name, now: Number(x.balance) || 0, moves: txs.filter((t) => t.account_id === x.id) })),
      ...accs.filter((x) => x.type === "CREDIT").map((x) => ({ id: x.id, group: "Cartão de crédito", name: x.name, now: -Math.abs(Number(x.balance) || 0), moves: txs.filter((t) => t.account_id === x.id) })),
      { id: "INVEST", group: "Investimentos", name: "Todas as aplicações", now: invNow, moves: txs.filter((t) => t.transfer_with === "INVEST").map((t) => ({ ...t, amount: -t.amount, transfer_with: t.account_id })) },
    ];
    const calc = (l: Ledger) => {
      const closing = l.now - sum(l.moves.filter((t) => t.date >= end));
      const mo = l.moves.filter((t) => t.date >= start && t.date < end).sort((x, y) => x.date.localeCompare(y.date) || x.amount - y.amount);
      return { closing, opening: closing - sum(mo), mo };
    };
    const sel = ledgers.find((l) => l.id === ledger) ?? ledgers[0];
    const { opening, closing, mo } = calc(sel);
    const inc = mo.filter((t) => t.amount > 0 && !isCarry(t)).reduce((s, t) => s + t.amount, 0);
    const out = mo.filter((t) => t.amount < 0 && !isCarry(t)).reduce((s, t) => s + t.amount, 0);
    let run = opening;
    const card = accs.find((x) => x.id === sel.id && x.type === "CREDIT");
    const mName = (m: string) => monthName(m).split(" ")[0];
    const lateIn = card ? carryIn(card.id, month) : 0; // atraso do mês anterior que entrou na dívida deste mês
    const lateOut = card ? carryIn(card.id, shiftMonth(month, 1)) : 0; // o que ficou pendente deste mês e passou para o seguinte
    const show = mo.filter((t) => !isCarry(t));
    const lateNote = card && (lateIn !== 0 || lateOut !== 0) && (
      <div className="late">
        {lateIn !== 0 && <div><span>Em atraso de {mName(shiftMonth(month, -1))}, somado à dívida deste mês</span><b className="neg">{brl(lateIn)}</b></div>}
        {lateOut !== 0 && <div><span>Ficou pendente de pagamento e passou para {mName(shiftMonth(month, 1))}</span><b className="neg">{brl(lateOut)}</b></div>}
      </div>);
    const nextDue = (d: number) => { const t = new Date(); let x = new Date(t.getFullYear(), t.getMonth(), d); if (x < new Date(t.getFullYear(), t.getMonth(), t.getDate())) x = new Date(t.getFullYear(), t.getMonth() + 1, d); return x.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }); };
    const other = (t: Tx) => (sel.id === "INVEST" ? accLabel(t.transfer_with ?? "") : t.transfer_with === "INVEST" ? "Investimentos" : t.transfer_with === "OUT" ? "Fora do app" : t.transfer_with ? accLabel(t.transfer_with) : "");

    return (<>
      <div className="row"><h1 style={{ margin: 0 }}>Extrato das contas</h1><MonthPick /></div>
      <div className="acards" role="tablist" aria-label="Contas">
        {ledgers.map((l) => { const c = calc(l); return (
          <button key={l.id} role="tab" aria-selected={l.id === sel.id} onClick={() => setLedger(l.id)}>
            <span className="tag">{l.group}</span>
            <span className="nm">{l.name}</span>
            <b className={c.closing < 0 ? "neg" : ""}>{tracked ? brl(c.closing) : "—"}</b>
          </button>); })}
      </div>

      {sel.id !== "INVEST" && (isOfx || accById[sel.id]?.manual) && (
        <div className="ofx-bar">
          <label className={`btn${busy ? " dis" : ""}`}>{busy ? "Importando…" : `Importar OFX em ${sel.name}`}
            <input type="file" accept=".ofx,.OFX,application/x-ofx,application/ofx" hidden disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; const a = accById[sel.id]; if (f && a) importOfx(f, a); }} />
          </label>
          <span className="tag">{accById[sel.id]?.type === "CREDIT" ? "Fatura do cartão em OFX: baixe no app do banco, em Faturas > Exportar." : "Extrato da conta em OFX: baixe no app ou site do banco, em Extrato > Exportar."} Pode importar o mesmo período de novo: o que já estava não duplica.</span>
        </div>)}
      {card && (<label className="due">Pagamento da fatura todo dia
        <input type="number" min={1} max={31} inputMode="numeric" placeholder="—" defaultValue={card.bill_due_day ?? ""} key={card.id}
          onBlur={(e) => { const v = e.target.value; if (String(card.bill_due_day ?? "") !== v) saveDueDay(card, v); }} />
        <span className="tag">{card.bill_due_day ? `Próximo pagamento: ${nextDue(card.bill_due_day)}` : card.pluggy_due_date ? `Banco informa vencimento em ${day(card.pluggy_due_date)}` : "Informe o dia em que você paga a fatura"}</span>
      </label>)}

      <div className="row" style={{ gap: 8, margin: "4px 0 10px" }}>
        <input type="search" placeholder="Buscar lançamento" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} />
      </div>
      {!tracked && <p className="tag">Saldo controlado a partir de novembro/2026; aqui dá para ver e editar os lançamentos.</p>}
      <div className="stmt" role="table" aria-label={`Extrato ${sel.name}`}>
        <div className="sr sh" role="row"><span>Data</span><span>Descrição</span><span>Categoria (toque para trocar)</span><span className="n">Entrada</span><span className="n">Saída</span><span className="n">Saldo</span></div>
        {tracked && <div className="sr so" role="row"><span>{day(start)}</span><span>Saldo anterior</span><span /><span /><span /><span className={`n ${opening < 0 ? "neg" : ""}`}>{brl(opening)}</span></div>}
        {tracked && lateIn !== 0 && <div className="sr" role="row"><span /><span className="tag">dos quais {brl(lateIn)} em atraso de {mName(shiftMonth(month, -1))}</span></div>}
        {show.length === 0 && <div className="sr" role="row"><span /><span className="tag">Nenhuma movimentação neste mês.</span></div>}
        {mo.map((t) => {
          run += t.amount;
          if (isCarry(t) || (q && !t.description.toLowerCase().includes(q.toLowerCase()))) return null;
          const xf = isXferCat(t.category_id) || sel.id === "INVEST";
          return (
          <div className={`sr${xf ? " sx" : ""}`} role="row" key={t.id}>
            <span>{day(t.date)}</span>
            <span className="ds" title={t.description}>{t.pending && <i className="pend">pendente</i>}{sel.id === "INVEST" ? `${t.amount > 0 ? "Aplicação" : "Resgate"} · ${t.description}` : t.description}</span>
            <span className="st-cat">
              <select aria-label={`Categoria de ${t.description}`} value={t.category_id ?? ""} onChange={(e) => setCategory(t.id, e.target.value)} className={t.category_id ? "" : "st-none"}>
                <option value="">A classificar</option>
                {([["A pagar (despesas)", "expense"], ["A receber (receitas)", "income"], ["Não conta no resumo", "ignore"]] as const).map(([label, k]) => (
                  <optgroup key={k} label={label}>{cats.filter((c) => c.kind === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>))}
              </select>
              {isXferCat(t.category_id) && sel.id !== "INVEST" && <XferTo t={t} value={t.transfer_with ?? ""} onPick={(v) => linkTransfer(t, v)} />}
            </span>
            <span className="n pos">{t.amount > 0 ? brl(t.amount) : ""}</span>
            <span className="n neg">{t.amount < 0 ? brl(t.amount) : ""}</span>
            <span className={`n ${run < 0 ? "neg" : ""}`}>{tracked ? brl(run) : ""}</span>
          </div>); })}
      </div>
      {!tracked ? lateNote : (<>
        <div className="sfoot">
          <div><span>Saldo inicial</span><b className={opening < 0 ? "neg" : ""}>{brl(opening)}</b></div>
          <div><span>Entradas</span><b className="pos">{brl(inc)}</b></div>
          <div><span>Saídas</span><b className="neg">{brl(out)}</b></div>
          <div><span>Saldo final</span><b className={closing < 0 ? "neg" : ""}>{brl(closing)}</b></div>
        </div>
        {lateNote}
        <p className="tag">Transferências (↔) saem negativas de uma conta e entram positivas na outra. Pagar a fatura com a conta corrente é saída na conta e entrada no cartão.{sel.id === "INVEST" ? " O saldo dos investimentos vem do banco e já inclui os rendimentos." : ""}</p>
      </>)}
    </>);
  }

  function Investments() {
    const gain = (v: Inv) => (v.amount_profit ? v.amount_profit : v.amount_original ? (v.balance ?? 0) - v.amount_original : null);
    const live = invs.filter((v) => v.status !== "TOTAL_WITHDRAWAL" && (v.balance ?? 0) > 0);
    const total = live.reduce((s, v) => s + (v.balance ?? 0), 0);
    const withOrig = live.filter((v) => v.amount_original);
    const profit = withOrig.reduce((s, v) => s + (gain(v) ?? 0), 0);
    const original = withOrig.reduce((s, v) => s + (v.amount_original ?? 0), 0);
    const bankOf = (v: Inv) => { const n = items.find((i) => i.id === v.item_id)?.connector_name; return n && !/meu ?pluggy/i.test(n) ? n : v.issuer ?? "Outros"; };
    const keyOf = (v: Inv) => (invGroup === "type" ? v.type ?? "OTHER" : bankOf(v));
    const groups = new Map<string, Inv[]>();
    live.forEach((v) => groups.set(keyOf(v), [...(groups.get(keyOf(v)) ?? []), v]));
    const arr = [...groups.entries()].map(([k, l]) => [k, l, l.reduce((s, v) => s + (v.balance ?? 0), 0)] as const).sort((a, b) => b[2] - a[2]);
    const palette = ["#2e6f8e", "#c2185b", "#ffa600", "#1f9e89", "#7a5195", "#ef5675", "#9aa6b2"];
    const color = (k: string, i: number) => (invGroup === "type" ? INV_COLOR[k] ?? "#9aa6b2" : palette[i % palette.length]);
    const label = (k: string) => (invGroup === "type" ? INV_TYPE[k] ?? k : k);
    const snapMax = Math.max(1, ...snaps.map((x) => x.total)), snapMin = Math.min(...snaps.map((x) => x.total), snapMax);
    if (!invs.length) return (<>
      <h1>Investimentos</h1>
      <p className="sub">Nenhum investimento encontrado ainda. Toque em <b>Atualizar</b> lá em cima para buscar os investimentos das contas conectadas.</p>
    </>);
    return (<>
      <h1>Investimentos</h1>
      <div className="grid2" style={{ marginTop: 10 }}>
        <section className="panel">
          <span className="tag">Total investido</span>
          <div className="big"><span className="key">{brl(total)}</span></div>
          <div className="cards3">
            <div><span>Valor aplicado</span><b>{original ? brl(original) : "–"}</b></div>
            <div><span>Rendimento</span><b className={profit >= 0 ? "pos" : "neg"}>{brl(profit)}</b></div>
            <div><span>Rentabilidade</span><b>{original ? `${((profit / original) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "–"}</b></div>
          </div>
        </section>
        <section className="panel">
          <div className="row"><span className="tag">Distribuição</span>
            <div className="seg"><button aria-pressed={invGroup === "type"} onClick={() => setInvGroup("type")}>Por tipo</button><button aria-pressed={invGroup === "bank"} onClick={() => setInvGroup("bank")}>Por emissor</button></div>
          </div>
          <div className="split" style={{ height: 16, marginTop: 12 }}>{arr.map(([k, , v], i) => <i key={k} style={{ width: `${(v / (total || 1)) * 100}%`, background: color(k, i) }} />)}</div>
          {arr.map(([k, , v], i) => (
            <div className="row alloc" key={k}><span><span className="dot" style={{ background: color(k, i), marginRight: 8 }} />{label(k)}</span><b>{brl(v)} · {Math.round((v / (total || 1)) * 100)}%</b></div>))}
        </section>
      </div>
      {snaps.length > 1 && (
        <section className="panel" style={{ marginTop: 16 }}>
          <span className="tag">Evolução do patrimônio investido</span>
          <div className="chart" style={{ gridTemplateColumns: `repeat(${Math.min(snaps.length, 30)},minmax(0,1fr))`, height: 140 }}>
            {snaps.slice(-30).map((x) => (
              <div className="col" key={x.day} title={`${day(x.day)}: ${brl(x.total)}`}>
                <div className="bars"><i className="in" style={{ width: "70%", height: `${15 + ((x.total - snapMin) / (snapMax - snapMin || 1)) * 85}%` }} /></div>
              </div>))}
          </div>
          <p className="tag">Um ponto por dia em que o app buscou os dados.</p>
        </section>)}
      {arr.map(([k, list, v], i) => (
        <section key={k} style={{ marginTop: 20 }}>
          <div className="row"><h2 style={{ margin: 0 }}><span className="dot" style={{ background: color(k, i), marginRight: 8 }} />{label(k)}</h2><b>{brl(v)}</b></div>
          <ul className="list invlist">{list.map((x) => (
            <li key={x.id}>
              <span className="d">{x.name}</span><span className="v">{brl(x.balance ?? 0)}</span>
              <span className="tag">
                {[x.subtype ? INV_SUB[x.subtype] ?? x.subtype : null, invGroup === "type" ? null : INV_TYPE[x.type ?? ""] ?? null, x.issuer, x.due_date ? `vence ${new Date(x.due_date + "T12:00").toLocaleDateString("pt-BR")}` : null, x.rate ? `${pct(x.rate)}${x.rate_type ? " " + x.rate_type : ""}` : null].filter(Boolean).join(" · ")}
              </span>
              <span className={`tag ${(gain(x) ?? 0) >= 0 ? "pos" : "neg"}`} style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {gain(x) !== null ? `${(gain(x) ?? 0) >= 0 ? "+" : ""}${brl(gain(x) ?? 0)}` : ""}{x.last_twelve_months_rate !== null ? ` · 12m ${pct(x.last_twelve_months_rate)}` : ""}
              </span>
            </li>))}
          </ul>
        </section>))}
    </>);
  }

  async function importOfx(file: File, acc: Acc) {
    setBusy(true); setMsg(null);
    try {
      const f = parseOfx(decodeOfx(await file.arrayBuffer()));
      if (!f) { setMsg({ t: `"${file.name}" não parece um arquivo OFX. No app ou site do banco, exporte o extrato ou a fatura no formato OFX (às vezes aparece como "Money").`, err: true }); return; }
      if (!f.txs.length) { setMsg({ t: `"${file.name}" é um OFX, mas não tem lançamentos no período. Confira as datas escolhidas no banco.`, err: true }); return; }
      if (f.kind !== "unknown" && (f.kind === "card") !== (acc.type === "CREDIT")) {
        setMsg({ t: `Esse arquivo é de ${f.kind === "card" ? "cartão de crédito" : "conta corrente"}, mas você escolheu "${acc.name}". Selecione ${f.kind === "card" ? "o cartão" : "a conta corrente"} no topo e importe de novo. Nada foi importado.`, err: true });
        return;
      }
      const uid = me?.id ?? (await sb.auth.getUser()).data.user?.id;
      if (!uid) { setMsg({ t: "Sua sessão expirou. Entre de novo e repita a importação.", err: true }); return; }
      // Mesma compra no mesmo dia duas vezes são duas compras: a chave conta as repetições (regras.md, armadilha 1).
      const seen = new Map<string, number>();
      const rows = f.txs.map((t) => {
        const base = t.fitid ? `f${t.fitid}` : `h${t.date}|${t.amount}|${normalize(t.description)}`;
        const n = (seen.get(base) ?? 0) + 1; seen.set(base, n);
        const cat = ruleMap.get(normalize(t.description));
        return { id: `ofx-${acc.id}-${base}${n > 1 ? `#${n}` : ""}`.slice(0, 250), user_id: uid, account_id: acc.id, date: t.date, description: t.description,
          amount: t.amount, category_id: cat ?? null, auto: !!cat, pending: false };
      });
      let added = 0;
      for (let i = 0; i < rows.length; i += 500) {
        const { data, error } = await sb.from("transactions").upsert(rows.slice(i, i + 500), { onConflict: "id", ignoreDuplicates: true }).select("id");
        if (error) { setMsg({ t: `Não deu para gravar: ${error.message}`, err: true }); return; }
        added += data?.length ?? 0;
      }
      const lastDate = f.txs.reduce((m, t) => (t.date > m ? t.date : m), "");
      const prevLast = txs.filter((t) => t.account_id === acc.id).reduce((m, t) => (t.date > m ? t.date : m), "");
      let balNote = "";
      if (f.balance !== null && (f.balanceDate ?? lastDate) >= prevLast) {
        const bal = acc.type === "CREDIT" ? Math.abs(f.balance) : f.balance;
        await sb.from("accounts").update({ balance: bal, updated_at: new Date().toISOString() }).eq("id", acc.id);
        balNote = ` Saldo atualizado pelo arquivo: ${brl(acc.type === "CREDIT" ? -bal : bal)}${f.balanceDate ? ` em ${dm(f.balanceDate)}` : ""}.`;
      } else if (f.balance === null) balNote = " O arquivo não traz saldo; o saldo desta conta fica sem atualizar.";
      await fetch("/api/transfers", { method: "POST" }).catch(() => null);
      await load();
      setMonth(lastDate.slice(0, 7)); setCalDay(0);
      const dup = rows.length - added;
      setMsg({ t: `${added} importado${added === 1 ? "" : "s"}${dup ? `, ${dup} já estava${dup === 1 ? "" : "m"} na base` : ""} em ${acc.name} (${dm(f.txs.reduce((m, t) => (t.date < m ? t.date : m), lastDate))} a ${dm(lastDate)}).${balNote}` });
    } catch (e) {
      setMsg({ t: `Não deu para ler "${file.name}": ${(e as Error).message}`, err: true });
    } finally {
      setBusy(false);
    }
  }
  async function renameAcc(a: Acc, name: string) {
    const n = name.trim().slice(0, 60);
    if (!n || n === a.name) return;
    const { error } = await sb.from("accounts").update({ name: n }).eq("id", a.id);
    if (error) setMsg({ t: error.message, err: true });
    else { setAccs((l) => l.map((x) => (x.id === a.id ? { ...x, name: n } : x))); setMsg({ t: `Conta renomeada para "${n}".` }); }
  }
  async function addAcc(type: "BANK" | "CREDIT") {
    const uid = me?.id; if (!uid) return;
    const name = type === "CREDIT" ? `Cartão de crédito ${accs.filter((a) => a.type === "CREDIT").length + 1}` : `Conta corrente ${accs.filter((a) => a.type !== "CREDIT").length + 1}`;
    const row = { id: `man-${crypto.randomUUID()}`, user_id: uid, item_id: null, manual: true, name, type, balance: null };
    const { error } = await sb.from("accounts").insert(row);
    if (error) setMsg({ t: error.message, err: true }); else { await load(); setMsg({ t: `"${name}" criada. Troque o nome se quiser.` }); }
  }

  async function signOut(scope: "local" | "global", next: string) {
    setBusy(true);
    await sb.auth.signOut({ scope });
    window.location.href = next;
  }
  async function saveRecMail(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const r = await fetch("/api/account/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: recMail ?? "" }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setMsg({ t: j.error ?? "Sem conexão. Tente de novo.", err: true }); return; }
    setMe((m) => (m ? { ...m, email: j.email ?? `${prof?.username}@${USER_DOMAIN}` } : m));
    setRecMail(null);
    setMsg({ t: j.email ? `Email de recuperação salvo: ${j.email}. Se esquecer a senha, o link chega nele.` : "Email de recuperação removido." });
  }
  async function changePw(e: React.FormEvent) {
    e.preventDefault();
    if (pw.a.length < 8) { setMsg({ t: "A senha nova precisa ter pelo menos 8 caracteres.", err: true }); return; }
    if (pw.a !== pw.b) { setMsg({ t: "As duas senhas não são iguais.", err: true }); return; }
    setBusy(true);
    const { error } = await sb.auth.updateUser({ password: pw.a });
    setBusy(false);
    if (error) setMsg({ t: `Não deu para trocar a senha: ${error.message}`, err: true });
    else { setPw({ a: "", b: "", open: false }); setMsg({ t: "Senha trocada. Use a nova senha da próxima vez que entrar." }); }
  }
  const dt = (iso: string) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");

  function Settings() {
    return (<>
      <h1>Ajustes</h1>
      <section className="panel usr">
        <span className="sec">Sua conta</span>
        <div className="usr-h">
          <span className="usr-a" aria-hidden>{(prof?.first_name ?? me?.email ?? "?").slice(0, 1).toUpperCase()}</span>
          <div>
            <div className="usr-e">{prof ? `${prof.first_name} ${prof.last_name}`.trim() : ""}{prof?.username ? <span className="tag"> · usuário {prof.username}</span> : null}</div>
            <div className="tag">{me ? (me.email.endsWith(`@${USER_DOMAIN}`) ? "Sem email de recuperação de senha" : `Email: ${me.email}`) : "Carregando…"}</div>
            <div className="tag">Conectado neste aparelho · último acesso {dt(me?.last ?? "")} · conta criada em {dt(me?.created ?? "").slice(0, 10)}</div>
          </div>
        </div>
        <div className="usr-b">
          <button className="btn ghost" disabled={busy} onClick={() => signOut("local", "/login?saiu=1")}>Sair</button>
          <button className="btn ghost" disabled={busy} onClick={() => signOut("local", "/login?trocar=1")}>Entrar com outra conta</button>
          <button className="btn ghost" disabled={busy} onClick={() => setPw({ ...pw, open: !pw.open })}>Trocar senha</button>
          {prof?.username && <button className="btn ghost" disabled={busy} onClick={() => setRecMail(recMail === null ? (me && !me.email.endsWith(`@${USER_DOMAIN}`) ? me.email : "") : null)}>Email de recuperação</button>}
          <button className="link" disabled={busy} onClick={() => signOut("global", "/login?saiu=todos")}>Sair de todos os aparelhos</button>
        </div>
        {recMail !== null && (
          <form className="usr-pw" onSubmit={saveRecMail}>
            <input type="email" autoComplete="email" placeholder="seu@email.com (vazio para remover)" value={recMail} onChange={(e) => setRecMail(e.target.value)} />
            <button className="btn" disabled={busy}>Salvar email</button>
          </form>)}
        {pw.open && (
          <form className="usr-pw" onSubmit={changePw}>
            <input type="password" autoComplete="new-password" placeholder="Senha nova (mín. 8)" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} />
            <input type="password" autoComplete="new-password" placeholder="Repita a senha nova" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} />
            <button className="btn" disabled={busy}>Salvar senha</button>
          </form>)}
        <p className="src">Seus dados ficam guardados na nuvem: ao entrar de novo, em qualquer aparelho, tudo volta como estava.</p>
      </section>
      {isOfx && (<>
        <h2>Suas contas</h2>
        <p className="sub">Os lançamentos chegam pelos arquivos OFX que você importa em Contas e lançamentos. Toque no nome para trocar.</p>
        <ul className="list">{accs.map((a) => (
          <li key={a.id}>
            <input type="text" className="acc-n" defaultValue={a.name} aria-label={`Nome da conta ${a.name}`} onBlur={(e) => renameAcc(a, e.target.value)} />
            <span className="tag">{a.type === "CREDIT" ? "Cartão de crédito" : "Conta corrente"}</span>
          </li>))}
        </ul>
        <div className="row" style={{ justifyContent: "flex-start" }}>
          <button className="btn ghost" onClick={() => addAcc("BANK")}>+ Conta corrente</button>
          <button className="btn ghost" onClick={() => addAcc("CREDIT")}>+ Cartão de crédito</button>
        </div>
      </>)}
      {!isOfx && <>
      <h2>Bancos conectados</h2>
      {!items.length && <p className="sub">Nenhum banco conectado ainda.</p>}
      {items.map((i) => (
        <div className="card" key={i.id}>
          <div className="row"><b>{i.connector_name ?? "Conexão"}</b><button className="link" onClick={() => removeItem(i.id)}>Remover</button></div>
          <div className="tag">Situação: {i.status ?? "?"} · Última busca: {i.last_sync ? new Date(i.last_sync).toLocaleString("pt-BR") : "nunca"}</div>
          {accs.length > 0 && <div className="tag">Contas: {accs.map((a) => accLabel(a.id)).join(", ")}</div>}
        </div>))}
      <div className="row" style={{ justifyContent: "flex-start", marginTop: 8 }}>
        <button className="btn" onClick={openConnect} disabled={busy}>Conectar banco</button>
      </div>
      <details style={{ marginTop: 14 }}>
        <summary className="tag" style={{ cursor: "pointer" }}>Já tenho um Item ID da Pluggy</summary>
        <div className="row" style={{ marginTop: 8 }}>
          <input type="text" placeholder="Cole o Item ID aqui" value={manualId} onChange={(e) => setManualId(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
          <button className="btn ghost" disabled={busy || !manualId.trim()} onClick={() => saveItem(manualId.trim())}>Adicionar</button>
        </div>
      </details>
      </>}

      <h2>Transferências entre contas</h2>
      <p className="sub">Pagamento de fatura, aplicações, resgates e transferências entre suas contas são marcados sozinhos como <b>Transferência entre contas</b> e não contam como gasto nem receita. Isso roda a cada atualização. Lançamentos que você classificou à mão não são alterados.</p>
      <button className="btn ghost" disabled={busy} onClick={async () => {
        setBusy(true); setMsg(null);
        try { const r = await api("/api/transfers", "POST"); setMsg({ t: `${r.transfers} lançamento(s) marcados como transferência entre contas.` }); await load(); }
        catch (e) { setMsg({ t: (e as Error).message, err: true }); }
        setBusy(false);
      }}>Procurar transferências agora</button>

      <h2>Categorias</h2>
      <ul className="list">{cats.map((c) => (
        <li key={c.id}><span className="d"><span className="dot" style={{ background: c.color, marginRight: 8 }} />{c.name}</span>
          <button className="link" onClick={() => delCat(c)}>Apagar</button>
          <span className="tag">{c.kind === "expense" ? "Gasto" : c.kind === "income" ? "Receita" : "Não conta no resumo"}</span></li>))}
      </ul>
      <form onSubmit={addCat} className="row" style={{ gap: 8 }}>
        <input type="text" placeholder="Nova categoria" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} style={{ flex: 2, minWidth: 160 }} />
        <select value={newCat.kind} onChange={(e) => setNewCat({ ...newCat, kind: e.target.value as Cat["kind"] })} style={{ flex: 1, minWidth: 120 }}>
          <option value="expense">Gasto</option><option value="income">Receita</option><option value="ignore">Não conta</option>
        </select>
        <input type="color" aria-label="Cor" value={newCat.color} onChange={(e) => setNewCat({ ...newCat, color: e.target.value })} style={{ width: 48, height: 44, border: 0, background: "none" }} />
        <button className="btn">Adicionar</button>
      </form>

    </>);
  }

  const tabs: [View, string][] = [["home", "O mês"], ["inbox", "Classificar"], ["acc", "Contas e lançamentos"], ["sum", "Categorias"], ["cut", "Cortar"], ["inv", "Investimentos"], ["set", "Ajustes"]];
  const shownTabs = tabs.filter(([v]) => v !== "inv" || !prof || prof.has_investments || invs.length > 0);

  return (
    <>
      <div className={`app${view === "inbox" ? "" : " wide"}`}>
        <header className="hd">
          <div>
            <span className="hd-k">Controle financeiro</span>
            <div className="hd-t">Olá{prof ? `, ${prof.first_name.split(" ")[0]}` : ""}</div>
            <span className="hd-s">{new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })} (Brasília) · {monthName(thisMonth()).split(" ")[0]} {isOpen(thisMonth()) ? "ainda está aberto" : "fechado"} · conta até {dm(lastBankDay)}{lastSync ? ` · banco lido ${new Date(lastSync).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}</span>
          </div>
          {items.length > 0 && <button className="btn ghost" onClick={syncNow} disabled={busy}>{busy ? "Atualizando…" : "Atualizar do banco"}</button>}
        </header>
        {msg && <p className={`msg${msg.err ? " err" : ""}`} role="status">{msg.t}</p>}
        <main>
          {loading ? <div className="empty">Carregando…</div>
            : view === "home" ? Home() : view === "inbox" ? Inbox() : view === "acc" ? Accounts() : view === "sum" ? Summary() : view === "cut" ? Cut() : view === "inv" ? Investments() : Settings()}
        </main>
      </div>
      <nav className="tabs" role="tablist">
        {shownTabs.map(([v, label]) => (
          <button key={v} role="tab" aria-selected={view === v} onClick={() => { setView(v); setLast(null); window.scrollTo(0, 0); }}>
            {label}{v === "inbox" && inbox.length > 0 && <span className="badge">{inbox.length}</span>}
          </button>))}
      </nav>
      {token && (
        <PluggyConnect
          connectToken={token}
          language="pt"
          countries={["BR"]}
          onSuccess={({ item }) => { setToken(null); saveItem(item.id); }}
          onError={(e) => setMsg({ t: `A conexão falhou: ${e.message}`, err: true })}
          onClose={() => setToken(null)}
        />
      )}
    </>
  );
}
