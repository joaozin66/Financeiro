"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { createClient } from "@/lib/supabase/client";
import { normalize } from "@/lib/text";

const PluggyConnect = dynamic(() => import("react-pluggy-connect").then((m) => m.PluggyConnect), { ssr: false });

type Cat = { id: string; name: string; color: string; kind: "expense" | "income" | "ignore" };
type Acc = { id: string; name: string; type: string; number: string | null; balance: number | null };
type Tx = { id: string; account_id: string; date: string; description: string; amount: number; pluggy_category: string | null; category_id: string | null; auto: boolean };
type Item = { id: string; connector_name: string | null; status: string | null; last_sync: string | null };
type View = "inbox" | "list" | "sum" | "set";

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
  const [view, setView] = useState<View>("inbox");
  const [cats, setCats] = useState<Cat[]>([]);
  const [accs, setAccs] = useState<Acc[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(thisMonth());
  const [accFilter, setAccFilter] = useState("all");
  const [q, setQ] = useState("");
  const [similar, setSimilar] = useState(true);
  const [last, setLast] = useState<{ ids: string[]; name: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [manualId, setManualId] = useState("");
  const [newCat, setNewCat] = useState({ name: "", kind: "expense" as Cat["kind"], color: "#2e6f8e" });

  const load = useCallback(async () => {
    const since = new Date(); since.setMonth(since.getMonth() - 13);
    const [c, a, i] = await Promise.all([
      sb.from("categories").select("id,name,color,kind").order("name"),
      sb.from("accounts").select("id,name,type,number,balance").order("name"),
      sb.from("items").select("id,connector_name,status,last_sync").order("created_at"),
    ]);
    const all: Tx[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from("transactions")
        .select("id,account_id,date,description,amount,pluggy_category,category_id,auto")
        .gte("date", since.toISOString().slice(0, 10)).order("date", { ascending: false }).range(from, from + 999);
      if (error) { setMsg({ t: error.message, err: true }); break; }
      all.push(...(data as Tx[]).map((t) => ({ ...t, amount: Number(t.amount) })));
      if (!data || data.length < 1000) break;
    }
    setCats((c.data as Cat[]) ?? []);
    setAccs((a.data as Acc[]) ?? []);
    setItems((i.data as Item[]) ?? []);
    setTxs(all);
    setLoading(false);
  }, [sb]);

  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const catById = useMemo(() => Object.fromEntries(cats.map((c) => [c.id, c])), [cats]);
  const accById = useMemo(() => Object.fromEntries(accs.map((a) => [a.id, a])), [accs]);
  const accLabel = (id: string) => { const a = accById[id]; if (!a) return ""; return a.type === "CREDIT" ? `Cartão ${a.name}` : a.name; };
  const inbox = txs.filter((t) => !t.category_id);

  async function categorize(t: Tx, cat: Cat) {
    let ids = [t.id];
    if (similar) {
      const key = normalize(t.description);
      ids = inbox.filter((x) => normalize(x.description) === key && Math.sign(x.amount) === Math.sign(t.amount)).map((x) => x.id);
      if (key) await sb.from("rules").upsert({ pattern: key, category_id: cat.id });
    }
    setTxs((p) => p.map((x) => (ids.includes(x.id) ? { ...x, category_id: cat.id, auto: false } : x)));
    setLast({ ids, name: cat.name });
    const { error } = await sb.from("transactions").update({ category_id: cat.id, auto: false }).in("id", ids);
    if (error) setMsg({ t: error.message, err: true });
  }

  async function undo() {
    if (!last) return;
    setTxs((p) => p.map((x) => (last.ids.includes(x.id) ? { ...x, category_id: null } : x)));
    await sb.from("transactions").update({ category_id: null }).in("id", last.ids);
    setLast(null);
  }

  async function setCategory(id: string, catId: string) {
    setTxs((p) => p.map((x) => (x.id === id ? { ...x, category_id: catId || null, auto: false } : x)));
    await sb.from("transactions").update({ category_id: catId || null, auto: false }).eq("id", id);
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
    if (!items.length) return (<>
      <h1>Bem-vindo</h1>
      <p className="sub">Comece conectando seu banco. Os lançamentos da conta e do cartão vão aparecer aqui para você classificar.</p>
      <button className="btn" onClick={() => setView("set")}>Conectar meu banco</button>
    </>);
    const undoBtn = last && <button className="link" onClick={undo}>Desfazer &quot;{last.name}&quot;</button>;
    if (!inbox.length) return (<>
      <h1>Tudo classificado</h1>
      <p className="sub">Nenhum lançamento esperando. {undoBtn}</p>
      <div className="empty">Os lançamentos novos chegam do banco todo dia de manhã. Você também pode tocar em &quot;Atualizar&quot; lá em cima.</div>
    </>);
    const t = inbox[0];
    const opts = cats.filter((c) => c.kind === "ignore" || (t.amount < 0 ? c.kind === "expense" : c.kind === "income"));
    return (<>
      <h1>Para que foi isso?</h1>
      <p className="sub">{inbox.length} lançamento{inbox.length > 1 ? "s" : ""} esperando categoria. {undoBtn}</p>
      <article className="tx" key={t.id}>
        <span className="tag">{day(t.date)} · {accLabel(t.account_id)}{t.pluggy_category ? ` · banco diz: ${t.pluggy_category}` : ""}</span>
        <div className="desc">{t.description}</div>
        <div className={`amt ${t.amount < 0 ? "neg" : "pos"}`}>{brl(t.amount)}</div>
        <div className="chips">
          {opts.map((c) => (
            <button key={c.id} onClick={() => categorize(t, c)}><span className="dot" style={{ background: c.color }} />{c.name}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={similar} onChange={(e) => setSimilar(e.target.checked)} />Usar a mesma categoria para lançamentos parecidos, agora e nos próximos</label>
      </article>
    </>);
  }

  function MonthPick() {
    return <input type="month" aria-label="Mês" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ maxWidth: 200 }} />;
  }

  function List() {
    const rows = txs.filter((t) => t.date.startsWith(month) && (accFilter === "all" || t.account_id === accFilter)
      && (!q || t.description.toLowerCase().includes(q.toLowerCase())));
    return (<>
      <h1>Lançamentos</h1>
      <p className="sub">Toque na categoria para trocar.</p>
      <div className="row" style={{ gap: 8 }}><MonthPick /><input type="search" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 140 }} /></div>
      <div className="filters">
        <button aria-pressed={accFilter === "all"} onClick={() => setAccFilter("all")}>Todas</button>
        {accs.map((a) => <button key={a.id} aria-pressed={accFilter === a.id} onClick={() => setAccFilter(a.id)}>{accLabel(a.id)}</button>)}
      </div>
      {!rows.length && <div className="empty">Nenhum lançamento neste filtro.</div>}
      <ul className="list">{rows.map((t) => (
        <li key={t.id}>
          <span className="d">{t.description}</span><span className={`v ${t.amount < 0 ? "neg" : "pos"}`}>{brl(t.amount)}</span>
          <span className="tag">{day(t.date)} · {accLabel(t.account_id)}{t.auto ? " · automático" : ""}</span><span />
          <select aria-label={`Categoria de ${t.description}`} value={t.category_id ?? ""} onChange={(e) => setCategory(t.id, e.target.value)}>
            <option value="">Sem categoria</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </li>))}
      </ul>
    </>);
  }

  function Summary() {
    const m = txs.filter((t) => t.date.startsWith(month) && catById[t.category_id ?? ""]?.kind !== "ignore");
    const inc = m.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
    const out = m.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0);
    const card = m.filter((t) => accById[t.account_id]?.type === "CREDIT").reduce((s, t) => s - t.amount, 0);
    const by: Record<string, number> = {};
    m.filter((t) => t.amount < 0).forEach((t) => { const k = t.category_id ?? "none"; by[k] = (by[k] || 0) - t.amount; });
    const arr = Object.entries(by).sort((a, b) => b[1] - a[1]);
    const max = arr[0]?.[1] || 1;
    return (<>
      <div className="row"><h1 style={{ margin: 0 }}>Sobrou em {monthName(month).split(" ")[0]}</h1><MonthPick /></div>
      <div className="big" style={{ marginTop: 10 }}><span className="key">{brl(inc - out)}</span></div>
      <div className="cards3"><div><span>Entrou</span><b>{brl(inc)}</b></div><div><span>Saiu</span><b>{brl(out)}</b></div><div><span>Gasto no cartão</span><b>{brl(card)}</b></div></div>
      <p className="tag">Pagamento de fatura e transferências entre suas contas não entram na conta, para não contar o mesmo gasto duas vezes.</p>
      <h2>Gastos por categoria</h2>
      {!arr.length && <div className="empty">Sem gastos neste mês.</div>}
      {arr.map(([k, v]) => { const c = catById[k]; return (
        <div className="bar" key={k}>
          <div className="row"><span>{c?.name ?? "Sem categoria"}</span><b style={{ whiteSpace: "nowrap" }}>{brl(v)} · {Math.round((v / out) * 100)}%</b></div>
          <div className="t"><div className="f" style={{ width: `${(v / max) * 100}%`, background: c?.color ?? "#c3cad2" }} /></div>
        </div>); })}
    </>);
  }

  function Settings() {
    return (<>
      <h1>Ajustes</h1>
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

      <h2>Conta</h2>
      <button className="btn ghost" onClick={async () => { await sb.auth.signOut(); window.location.href = "/login"; }}>Sair</button>
    </>);
  }

  const tabs: [View, string][] = [["inbox", "Classificar"], ["list", "Lançamentos"], ["sum", "Resumo"], ["set", "Ajustes"]];

  return (
    <>
      <div className="app">
        <div className="top">
          <span className="sync">{lastSync ? <><i />Atualizado {new Date(lastSync).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</> : "Sem banco conectado"}</span>
          {items.length > 0 && <button className="link" onClick={syncNow} disabled={busy}>{busy ? "Atualizando…" : "Atualizar"}</button>}
        </div>
        {msg && <p className={`msg${msg.err ? " err" : ""}`} role="status">{msg.t}</p>}
        <main>
          {loading ? <div className="empty">Carregando…</div>
            : view === "inbox" ? Inbox() : view === "list" ? List() : view === "sum" ? Summary() : Settings()}
        </main>
      </div>
      <nav className="tabs" role="tablist">
        {tabs.map(([v, label]) => (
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
