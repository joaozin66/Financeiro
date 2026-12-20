// Motor da previsão de caixa (regras.md, seção 5, e skill previsao-de-caixa).
// Tudo aqui é soma, mediana e regra de três sobre os lançamentos da base: sem regressão, sem média móvel.
// A conta carrega os centavos inteiros; só a tela arredonda.
import { normalize } from "./text";

export type PTx = {
  id: string;
  date: string; // AAAA-MM-DD
  desc: string;
  amount: number; // negativo = saída
  card: boolean; // lançamento do cartão (não é caixa)
  cat: string; // nome da categoria ("" = a classificar)
  kind: "expense" | "income" | "ignore" | "none";
  fatura: boolean; // pagamento de fatura na conta corrente
  carry: boolean; // saldo em atraso do cartão (dívida que passou de mês)
};
export type PInput = {
  txs: PTx[];
  bankBalance: number | null; // saldo de hoje das contas correntes, como o banco informa
  balanceStart: string | null; // a partir de quando o saldo é controlado
  importStart: string;
  dueDay: number | null; // dia de vencimento da fatura
};
export type Natureza = "Comprometido" | "Fixo" | "Variavel" | "Interno";
export type Item = { key: string; desc: string; cat: string; card: boolean; day: number; value: number; months: number; interno: boolean; anual?: number };
export type Evento = { date: string; desc: string; amount: number; tipo: "recorrente" | "parcela" | "fatura" | "ritmo"; interno?: boolean };
export type Parcela = { key: string; desc: string; card: boolean; value: number; k: number; n: number; lastMonth: string; day: number; cat: string };

/** Fatura fecha 7 dias antes do vencimento (Nubank: fecha dia 2, vence dia 9 — regras.md, seção 9). */
export const CLOSE_OFFSET = 7;
/** Ritmo só com 7 dias de conta corrente no mês (regras.md, seção 5). */
export const MIN_PACE_DAYS = 7;
/** Pouca folga: menor saldo abaixo de 8% do que sai da conta no mês. */
export const FOLGA = 0.08;

// ---------- datas ----------
export const ym = (d: string) => d.slice(0, 7);
export const shiftM = (m: string, n: number) => { const x = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5) - 1 + n, 1)); return x.toISOString().slice(0, 7); };
export const daysIn = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).getUTCDate();
export const monthEnd = (m: string) => `${m}-${String(daysIn(m)).padStart(2, "0")}`;
export const dateOf = (m: string, d: number) => `${m}-${String(Math.min(Math.max(1, d), daysIn(m))).padStart(2, "0")}`;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayN = (d: string) => +d.slice(8, 10);

// ---------- números ----------
export const median = (v: number[]) => { if (!v.length) return 0; const a = [...v].sort((x, y) => x - y), h = Math.floor(a.length / 2); return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
const sum = (l: { amount: number }[]) => l.reduce((s, t) => s + t.amount, 0);

// ---------- classificação ----------
const PARC = /parcela\s*(\d{1,3})\s*(?:\/|de)\s*(\d{1,3})/i;
export const parcelaOf = (desc: string) => { const m = PARC.exec(desc); if (!m) return null; const k = +m[1], n = +m[2]; return k >= 1 && n >= k ? { k, n } : null; };
const baseDesc = (desc: string) => normalize(desc.replace(PARC, " "));
export const itemKey = (t: PTx) => `${t.card ? "C" : "B"}|${t.amount < 0 ? "-" : "+"}|${baseDesc(t.desc)}`;
const isRend = (t: PTx) => normalize(t.cat) === "rendimentos";
/** Dinheiro que só trocou de lugar: transferência entre contas, investimento, rendimento. A fatura paga não entra aqui. */
export const isInterno = (t: PTx) => t.kind === "ignore" && !t.fatura;
/** Gasto por compra (abas Categorias e Cortar): cartão na data da compra, fatura paga fora. */
export const isGasto = (t: PTx) => t.amount < 0 && t.kind !== "ignore" && !t.carry && !t.fatura;
/** O que entra na fatura do cartão: compras, estornos e atraso; o pagamento recebido fica fora. */
const inFatura = (t: PTx) => t.card && (t.kind !== "ignore" || t.carry);

// ---------- meses ----------
export function lastBankDay(txs: PTx[]) { return txs.filter((t) => !t.card).reduce((m, t) => (t.date > m ? t.date : m), ""); }
/** Meses fechados: a conta corrente já passou do último dia. */
export function closedMonths(txs: PTx[], importStart: string) {
  const last = lastBankDay(txs); if (!last) return [] as string[];
  const out: string[] = [];
  for (let m = ym(importStart); m <= ym(last); m = shiftM(m, 1)) if (monthEnd(m) <= last && `${m}-01` >= importStart.slice(0, 7) + "-01") out.push(m);
  return out;
}
/** Até 6 meses fechados antes de m, do mais recente para o mais antigo. */
export const histBefore = (closed: string[], m: string) => closed.filter((x) => x < m).reverse().slice(0, 6);

// ---------- conta fixa por repetição ----------
/**
 * Recorrente: aparece em pelo menos 2 dos 3 últimos meses fechados, com até 4 dias de diferença e no máximo
 * uma vez por mês naquele dia. Agrupa por descrição E por dia. Gasto frequente (3 ou mais vezes num mês) não é conta fixa.
 * Parcela, fatura, atraso e rendimento ficam fora (têm regra própria).
 */
export function detectRecurring(txs: PTx[], hist: string[]): Item[] {
  const last3 = hist.slice(0, 3);
  if (last3.length < 2) return [];
  const pool = txs.filter((t) => !t.fatura && !t.carry && !isRend(t) && !parcelaOf(t.desc) && (!t.card || t.kind !== "ignore"));
  const byKey = new Map<string, PTx[]>();
  for (const t of pool) if (hist.includes(ym(t.date))) { const k = itemKey(t); byKey.set(k, [...(byKey.get(k) ?? []), t]); }
  const items: Item[] = [];
  for (const [key, list] of byKey) {
    const per = new Map<string, number>();
    list.filter((t) => last3.includes(ym(t.date))).forEach((t) => per.set(ym(t.date), (per.get(ym(t.date)) ?? 0) + 1));
    if ([...per.values()].some((n) => n >= 3)) continue; // gasto frequente
    const recent = list.filter((t) => last3.includes(ym(t.date))).sort((a, b) => dayN(a.date) - dayN(b.date));
    const clusters: PTx[][] = [];
    for (const t of recent) { const c = clusters.find((c) => Math.abs(dayN(c[0].date) - dayN(t.date)) <= 4); if (c) c.push(t); else clusters.push([t]); }
    for (const c of clusters) {
      const ms = c.map((t) => ym(t.date));
      if (new Set(ms).size < 2 || new Set(ms).size !== ms.length) continue;
      const d = Math.round(median(c.map((t) => dayN(t.date))));
      const same = list.filter((t) => Math.abs(dayN(t.date) - d) <= 4); // nos meses fechados em que apareceu, até 6
      const newest = same.reduce((a, b) => (b.date > a.date ? b : a));
      items.push({ key, desc: newest.desc, cat: newest.cat, card: newest.card, day: d, value: median(same.map((t) => t.amount)), months: new Set(same.map((t) => ym(t.date))).size, interno: isInterno(newest) });
    }
  }
  return items;
}
/** Seguro anual: 1 vez nos últimos 12 meses fechados. */
export function detectAnual(txs: PTx[], closed: string[], m: string): Item[] {
  const last12 = closed.filter((x) => x < m).slice(-12);
  const by = new Map<string, PTx[]>();
  txs.filter((t) => t.amount < 0 && normalize(t.cat) === "seguros" && last12.includes(ym(t.date))).forEach((t) => by.set(itemKey(t), [...(by.get(itemKey(t)) ?? []), t]));
  return [...by.entries()].filter(([, l]) => l.length === 1).map(([key, [t]]) => ({ key, desc: t.desc, cat: t.cat, card: t.card, day: dayN(t.date), value: t.amount, months: 1, interno: false, anual: +t.date.slice(5, 7) }));
}
const matches = (it: Item, t: PTx) => itemKey(t) === it.key && Math.abs(dayN(t.date) - it.day) <= 4;
const isRecurringTx = (items: Item[], t: PTx) => items.some((it) => matches(it, t));

// ---------- parcelas ----------
/** Séries de parcelas pela última "k/n" vista: o que resta se lê, não se estima. */
export function parcelSeries(txs: PTx[]): Parcela[] {
  const by = new Map<string, Parcela>();
  for (const t of txs) {
    const p = parcelaOf(t.desc); if (!p || t.amount >= 0) continue;
    const key = `${itemKey(t)}|${p.n}|${Math.round(t.amount)}`;
    const cur = by.get(key);
    if (!cur || p.k > cur.k) by.set(key, { key, desc: t.desc.replace(PARC, "").replace(/[\s\-–·]+$/, "").trim(), card: t.card, value: t.amount, k: p.k, n: p.n, lastMonth: ym(t.date), day: dayN(t.date), cat: t.cat });
  }
  return [...by.values()];
}
/** Parcelas que caem no mês m (ainda não vistas nele). */
const parcelsIn = (ps: Parcela[], m: string) => ps.filter((p) => m > p.lastMonth && m <= shiftM(p.lastMonth, p.n - p.k));

// ---------- fatura ----------
export const dueDate = (m: string, dueDay: number) => dateOf(m, dueDay);
export const closeDate = (m: string, dueDay: number) => addDays(dueDate(m, dueDay), -CLOSE_OFFSET);

type Ctx = { txs: PTx[]; items: Item[]; anual: Item[]; parcels: Parcela[]; hist: string[]; skip: Set<string> };

/** Gasto mensal "normal" de uma fatia: mediana dos meses do histórico (meses sem gasto contam como zero). */
const normalOf = (ctx: Ctx, f: (t: PTx) => boolean) => median(ctx.hist.map((m) => -sum(ctx.txs.filter((t) => ym(t.date) === m && f(t)))));
const cardVar = (ctx: Ctx) => (t: PTx) => t.card && isGasto(t) && !parcelaOf(t.desc) && !isRecurringTx(ctx.items, t);
const bankVar = (ctx: Ctx) => (t: PTx) => !t.card && isGasto(t) && !parcelaOf(t.desc) && !isRecurringTx(ctx.items, t);

/**
 * Total da fatura do ciclo (a, b]: compras já conhecidas até `known`; depois disso, as recorrentes do cartão no dia,
 * as parcelas que restam e o variável do cartão por dia (`rate`).
 */
function cardCycle(ctx: Ctx, a: string, b: string, known: string, rate: number) {
  let total = 0;
  const kn = ctx.txs.filter((t) => inFatura(t) && t.date > a && t.date <= b && t.date <= known);
  total += sum(kn);
  const from = known > a ? known : a;
  if (from < b) {
    for (let d = addDays(from, 1); d <= b; d = addDays(d, 1)) {
      const m = ym(d), dn = dayN(d), last = dn === daysIn(m);
      for (const it of ctx.items) if (it.card && !ctx.skip.has(it.key) && (it.day === dn || (last && it.day > dn))) total += it.value;
      for (const it of ctx.anual) if (it.card && !ctx.skip.has(it.key) && it.anual === +m.slice(5) && (it.day === dn || (last && it.day > dn))) total += it.value;
      for (const p of parcelsIn(ctx.parcels, m)) if (p.card && (p.day === dn || (last && p.day > dn))) total += p.value;
      total -= rate;
    }
  }
  return { total, known: sum(kn) };
}
const monthsBetween = (a: string, b: string) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5) - +a.slice(5));

// ---------- o mês ----------
export type Dia = { d: number; date: string; flow: number; saldo: number; real: boolean; top: string };
export type Previsao = {
  month: string; cut: string; c: number; days: number; open: boolean; hist: number;
  pace: boolean; // true = variável pelo ritmo; false = pelo normal (menos de 7 dias)
  entrouReal: number; saiuReal: number; entrouPrev: number; saiuPrev: number;
  abertura: number; aberturaReal: boolean; fim: number;
  dias: Dia[]; eventos: Evento[]; naoCaiu: Item[];
  aperto: { d: number; from: number; to: number; saldo: number }; estado: "negativo" | "pouca" | "folgado" | "variacao";
  fatura: { date: string; total: number; known: number } | null;
  ritmo: { real: number; prev: number };
};

export function abertura(inp: PInput, m: string) {
  const bank = inp.txs.filter((t) => !t.card);
  const tracked = !!inp.balanceStart && inp.bankBalance !== null && `${m}-01` >= inp.balanceStart;
  if (tracked) return { v: inp.bankBalance! - sum(bank.filter((t) => t.date >= `${m}-01`)), real: true };
  return { v: sum(bank.filter((t) => t.date >= inp.importStart && t.date < `${m}-01`)), real: false };
}

/**
 * Como o mês m deve fechar, sabendo só o que aconteceu até `cut` (inclusive).
 * `full` (opcional) é a base inteira, usada só para o saldo de abertura (um fato no dia do corte).
 */
export function forecastMonth(inp: PInput, m: string, cut: string, opts: { skip?: Set<string>; full?: PInput } = {}): Previsao {
  const txs = inp.txs.filter((t) => t.date <= cut || (t.card && !opts.full)); // compra de cartão depois do corte entra, mas não move o corte
  const closed = closedMonths(txs.filter((t) => t.date <= cut), inp.importStart);
  const hist = histBefore(closed, m);
  const ctx: Ctx = { txs, items: detectRecurring(txs, hist), anual: detectAnual(txs, closed, m), parcels: parcelSeries(txs.filter((t) => ym(t.date) < m || t.date <= cut)), hist, skip: opts.skip ?? new Set() };
  const days = daysIn(m);
  const c = cut >= monthEnd(m) ? days : ym(cut) === m ? dayN(cut) : 0;
  const open = c < days;
  const inM = txs.filter((t) => ym(t.date) === m);
  const bankM = inM.filter((t) => !t.card && t.date <= cut);
  const eventos: Evento[] = [];
  const naoCaiu: Item[] = [];
  const at = (d: number) => dateOf(m, Math.max(d, c + 1));

  if (open) {
    // 1 e 2. recorrentes da conta: já caiu = real (está em bankM); vai cair = o normal do item, no dia dele
    for (const it of ctx.items.filter((x) => !x.card && !ctx.skip.has(x.key))) {
      if (bankM.some((t) => matches(it, t))) continue;
      if (it.day + 4 < c) { naoCaiu.push(it); continue; }
      eventos.push({ date: at(it.day), desc: it.desc, amount: it.value, tipo: "recorrente", interno: it.interno });
    }
    for (const it of ctx.anual.filter((x) => !x.card && !ctx.skip.has(x.key) && x.anual === +m.slice(5))) if (!bankM.some((t) => itemKey(t) === it.key)) eventos.push({ date: at(it.day), desc: it.desc, amount: it.value, tipo: "recorrente" });
    // 3. parcelas da conta que restam neste mês
    for (const p of parcelsIn(ctx.parcels, m).filter((x) => !x.card)) eventos.push({ date: at(p.day), desc: `${p.desc} (${p.k + monthsBetween(p.lastMonth, m)}/${p.n})`, amount: p.value, tipo: "parcela" });
  }
  // fatura: entra no vencimento, pelo total do ciclo (o cartão não é diluído)
  let fatura: Previsao["fatura"] = null;
  // até onde o cartão é conhecido: a última compra que veio do banco (pode passar do corte da conta, ou ficar antes dele)
  const cardKnown = txs.filter((t) => t.card).reduce((x, t) => (t.date > x ? t.date : x), "") || cut;
  const cardM = inM.filter((t) => cardVar(ctx)(t) && t.date <= cardKnown);
  const cardDays = ym(cardKnown) === m ? dayN(cardKnown) : ym(cardKnown) > m ? days : 0;
  const cardRate = cardDays >= MIN_PACE_DAYS ? -sum(cardM) / cardDays : normalOf(ctx, cardVar(ctx)) / 30;
  if (inp.dueDay && open) {
    const due = dueDate(m, inp.dueDay);
    const paid = bankM.some((t) => t.fatura);
    if (!paid && due > cut) {
      const cy = cardCycle(ctx, closeDate(shiftM(m, -1), inp.dueDay), closeDate(m, inp.dueDay), cardKnown, cardRate);
      fatura = { date: due, total: cy.total, known: cy.known };
      if (cy.total < 0) eventos.push({ date: due, desc: "Fatura do cartão", amount: cy.total, tipo: "fatura" });
    }
  }
  // 4. o resto das saídas da conta: ritmo até o corte esticado para o mês (ou o normal, com menos de 7 dias)
  const varReal = -sum(bankM.filter(bankVar(ctx)));
  const pace = c >= MIN_PACE_DAYS;
  const varPrev = !open ? varReal : pace ? (varReal / c) * days : Math.max(varReal, normalOf(ctx, bankVar(ctx)));
  const resto = Math.max(0, varPrev - varReal);
  if (open && resto > 0) { const per = resto / (days - c); for (let d = c + 1; d <= days; d++) eventos.push({ date: dateOf(m, d), desc: "Gastos do dia a dia (ritmo)", amount: -per, tipo: "ritmo" }); }

  // somas de caixa: Interno fora; fatura paga é saída
  const realIn = bankM.filter((t) => t.amount > 0 && !isInterno(t)), realOut = bankM.filter((t) => t.amount < 0 && !isInterno(t));
  const entrouReal = sum(realIn), saiuReal = -sum(realOut);
  const evIn = eventos.filter((e) => e.amount > 0 && !e.interno), evOut = eventos.filter((e) => e.amount < 0 && !e.interno);
  const entrouPrev = entrouReal + sum(evIn), saiuPrev = saiuReal - sum(evOut);

  // dia a dia da conta: real até o corte (Interno incluído, é caixa), depois os eventos
  const ab = abertura(opts.full ?? inp, m);
  const dias: Dia[] = [];
  let s = ab.v;
  for (let d = 1; d <= days; d++) {
    const date = dateOf(m, d);
    const real = d <= c;
    const fl = real ? bankM.filter((t) => t.date === date) : [];
    const ev = real ? [] : eventos.filter((e) => e.date === date);
    const flow = sum(fl) + sum(ev);
    s += flow;
    const big = [...fl.map((t) => ({ a: t.amount, n: t.cat || t.desc })), ...ev.map((e) => ({ a: e.amount, n: e.tipo === "ritmo" ? "" : e.desc }))].sort((x, y) => Math.abs(y.a) - Math.abs(x.a))[0];
    dias.push({ d, date, flow, saldo: s, real, top: big?.n ?? "" });
  }
  const worst = dias.reduce((a, b) => (b.saldo < a.saldo ? b : a), dias[0]);
  const aperto = { d: worst.d, from: Math.max(1, worst.d - 1), to: Math.min(days, worst.d + 1), saldo: worst.saldo };
  const estado: Previsao["estado"] = !ab.real ? "variacao" : worst.saldo < 0 ? "negativo" : worst.saldo < FOLGA * saiuPrev ? "pouca" : "folgado";
  return { month: m, cut, c, days, open, hist: hist.length, pace, entrouReal, saiuReal, entrouPrev, saiuPrev, abertura: ab.v, aberturaReal: ab.real, fim: s, dias, eventos, naoCaiu, aperto, estado, fatura, ritmo: { real: varReal, prev: varPrev } };
}

// ---------- próximos três meses ----------
export type Mes3 = { month: string; entra: number; sai: number; fim: number; menor: number; menorDia: number; fatura: number; parcelas: number };
/** Mesma regra do Previsto, por item: recorrentes no dia, parcelas que restam, fatura do ciclo, variável pelo normal. */
export function nextMonths(inp: PInput, from: string, start: number, cut: string, skip: Set<string>, n = 3): Mes3[] {
  const txs = inp.txs;
  const closed = closedMonths(txs.filter((t) => t.date <= cut), inp.importStart);
  const hist = histBefore(closed, shiftM(ym(cut), 1));
  const ctx: Ctx = { txs, items: detectRecurring(txs, hist), anual: detectAnual(txs, closed, shiftM(ym(cut), 1)), parcels: parcelSeries(txs), hist, skip };
  const cardKnown = txs.filter((t) => t.card).reduce((x, t) => (t.date > x ? t.date : x), "") || cut;
  const cardRate = normalOf(ctx, cardVar(ctx)) / 30;
  const bankNormal = normalOf(ctx, bankVar(ctx));
  const out: Mes3[] = [];
  let s = start;
  for (let i = 1; i <= n; i++) {
    const m = shiftM(from, i), days = daysIn(m);
    const ev: { d: number; a: number; interno?: boolean }[] = [];
    for (const it of ctx.items) if (!it.card && !skip.has(it.key)) ev.push({ d: Math.min(it.day, days), a: it.value, interno: it.interno });
    for (const it of ctx.anual) if (!it.card && !skip.has(it.key) && it.anual === +m.slice(5)) ev.push({ d: Math.min(it.day, days), a: it.value });
    const ps = parcelsIn(ctx.parcels, m);
    const parc = sum(ps.map((p) => ({ amount: p.value })));
    for (const p of ps.filter((x) => !x.card)) ev.push({ d: Math.min(p.day, days), a: p.value });
    let fat = 0;
    if (inp.dueDay) {
      fat = cardCycle(ctx, closeDate(shiftM(m, -1), inp.dueDay), closeDate(m, inp.dueDay), cardKnown, cardRate).total;
      ev.push({ d: Math.min(inp.dueDay, days), a: fat });
    }
    for (let d = 1; d <= days; d++) ev.push({ d, a: -bankNormal / days });
    let menor = Infinity, menorDia = 1;
    for (let d = 1; d <= days; d++) { s += ev.filter((e) => e.d === d).reduce((x, e) => x + e.a, 0); if (s < menor) { menor = s; menorDia = d; } }
    out.push({ month: m, entra: ev.filter((e) => e.a > 0 && !e.interno).reduce((x, e) => x + e.a, 0), sai: -ev.filter((e) => e.a < 0 && !e.interno).reduce((x, e) => x + e.a, 0), fim: s, menor, menorDia, fatura: fat, parcelas: -parc });
  }
  return out;
}

// ---------- corte ----------
const CANCELAVEL = ["assinaturas", "lazer", "seguros"];
export type Corte = Item & { seguro: boolean };
/** Só o que se resolve cancelando, com repetição, varrendo todas as origens. Quem marca é a pessoa. */
export function cancelaveis(inp: PInput, m: string): Corte[] {
  const closed = closedMonths(inp.txs, inp.importStart);
  const hist = histBefore(closed, shiftM(ym(lastBankDay(inp.txs)), 1));
  const all = [...detectRecurring(inp.txs, hist), ...detectAnual(inp.txs, closed, shiftM(m, 1))];
  return all.filter((it) => it.value < 0 && CANCELAVEL.includes(normalize(it.cat))).map((it) => ({ ...it, seguro: normalize(it.cat) === "seguros" })).sort((a, b) => a.value - b.value);
}

/** Variável acima do normal, por categoria. No mês aberto, pelo ritmo esticado (nunca o realizado pela metade). */
export function excessos(inp: PInput, p: Previsao) {
  const closed = closedMonths(inp.txs, inp.importStart);
  const hist = histBefore(closed, p.month);
  if (!hist.length || (p.open && !p.pace)) return [];
  const items = detectRecurring(inp.txs, hist);
  const varT = (t: PTx) => isGasto(t) && !parcelaOf(t.desc) && !isRecurringTx(items, t);
  const cats = new Set(inp.txs.filter((t) => ym(t.date) === p.month && varT(t)).map((t) => t.cat));
  const out: { cat: string; valor: number; normal: number; excesso: number }[] = [];
  for (const cat of cats) {
    const f = (t: PTx) => varT(t) && t.cat === cat;
    const real = -sum(inp.txs.filter((t) => ym(t.date) === p.month && t.date <= p.cut && f(t)));
    const valor = p.open ? (real / p.c) * p.days : real;
    const normal = median(hist.map((m) => -sum(inp.txs.filter((t) => ym(t.date) === m && f(t)))));
    if (valor - normal > 0.005) out.push({ cat, valor, normal, excesso: valor - normal });
  }
  return out.sort((a, b) => b.excesso - a.excesso);
}

/** Parcelas em aberto: quanto falta e até quando. */
export function parcelasAbertas(inp: PInput) {
  return parcelSeries(inp.txs).filter((p) => p.n > p.k).map((p) => ({ ...p, faltam: p.n - p.k, total: (p.n - p.k) * p.value, ate: shiftM(p.lastMonth, p.n - p.k) })).sort((a, b) => a.total - b.total);
}

// ---------- normal por categoria e natureza ----------
export function natureza(t: PTx, items: Item[]): Natureza {
  if (isInterno(t)) return "Interno";
  if (t.fatura || parcelaOf(t.desc)) return "Comprometido";
  return isRecurringTx(items, t) ? "Fixo" : "Variavel";
}
export function normais(inp: PInput, m: string) {
  const hist = histBefore(closedMonths(inp.txs, inp.importStart), m);
  const items = detectRecurring(inp.txs, hist);
  const keys = new Map<string, number[]>();
  for (const h of hist) {
    const by = new Map<string, number>();
    inp.txs.filter((t) => ym(t.date) === h && isGasto(t)).forEach((t) => { const k = `${t.cat}|${natureza(t, items)}`; by.set(k, (by.get(k) ?? 0) - t.amount); });
    for (const k of by.keys()) if (!keys.has(k)) keys.set(k, []);
  }
  const out = new Map<string, number>();
  for (const k of keys.keys()) {
    const [cat, nat] = k.split("|");
    out.set(k, median(hist.map((h) => -sum(inp.txs.filter((t) => ym(t.date) === h && isGasto(t) && t.cat === cat && natureza(t, items) === nat)))));
  }
  return { hist: hist.length, normal: out };
}

// ---------- verificações (antes de construir) ----------
/** Ciclo do cartão: some as compras de cada janela de fechamento e compare com cada fatura paga. */
export function checaFaturas(inp: PInput) {
  if (!inp.dueDay) return null;
  const ctx: Ctx = { txs: inp.txs, items: [], anual: [], parcels: [], hist: [], skip: new Set() };
  const pagos = new Map<string, number>();
  inp.txs.filter((t) => !t.card && t.fatura).forEach((t) => pagos.set(ym(t.date), (pagos.get(ym(t.date)) ?? 0) + t.amount));
  const firstCard = inp.txs.filter((t) => t.card).reduce((x, t) => (!x || t.date < x ? t.date : x), "");
  let ok = 0, total = 0;
  const falhas: { month: string; paga: number; ciclo: number }[] = [];
  for (const [m, paga] of pagos) {
    const a = closeDate(shiftM(m, -1), inp.dueDay);
    if (!firstCard || a < firstCard) continue; // ciclo começa antes dos dados: não dá para conferir
    const ciclo = cardCycle(ctx, a, closeDate(m, inp.dueDay), "9999-12-31", 0).total;
    total++;
    if (Math.abs(paga - ciclo) < 0.01) ok++; else falhas.push({ month: m, paga, ciclo });
  }
  return { ok, total, falhas };
}

// ---------- aferição ----------
export type Afericao = { month: string; cutDay: number; prevSai: number; realSai: number; prevEntra: number; realEntra: number; prevFim: number; realFim: number };
/** Esconde os 3 últimos meses fechados e projeta cada um a partir do mesmo dia do corte atual. */
export function afericao(inp: PInput, cutDay: number, ate: string): Afericao[] {
  const closed = closedMonths(inp.txs, inp.importStart).filter((m) => m <= ate);
  return closed.slice(-3).map((m) => {
    const cd = Math.min(cutDay, daysIn(m) - 1);
    const cut = dateOf(m, cd);
    const p = forecastMonth({ ...inp, txs: inp.txs.filter((t) => t.date <= cut) }, m, cut, { full: inp });
    const real = forecastMonth(inp, m, monthEnd(m), { full: inp });
    return { month: m, cutDay: cd, prevSai: p.saiuPrev, realSai: real.saiuReal, prevEntra: p.entrouPrev, realEntra: real.entrouReal, prevFim: p.fim, realFim: real.fim };
  });
}
