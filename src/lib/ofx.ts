// Leitor de OFX (extrato de conta e fatura de cartão). Aceita o formato antigo (SGML) e o XML.
export type OfxTx = { fitid: string; date: string; amount: number; description: string };
export type OfxFile = { kind: "bank" | "card" | "unknown"; txs: OfxTx[]; balance: number | null; balanceDate: string | null; start: string | null; end: string | null };

export function decodeOfx(buf: ArrayBuffer): string {
  const head = new TextDecoder("latin1").decode(buf.slice(0, 400));
  const latin = /CHARSET:\s*(1252|ISO-?8859)/i.test(head) || /encoding="(windows-1252|iso-8859-1)"/i.test(head);
  return new TextDecoder(latin ? "windows-1252" : "utf-8").decode(buf);
}

const tag = (block: string, name: string) => {
  const m = new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block);
  return m ? m[1].trim() : "";
};
const day = (v: string) => (/^\d{8}/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}` : null);
const num = (v: string) => { if (!v) return NaN; const t = v.replace(/\s/g, ""); return Number(t.includes(",") && !t.includes(".") ? t.replace(",", ".") : t.replace(/,/g, "")); };
const clean = (v: string) => v.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

export function parseOfx(text: string): OfxFile | null {
  if (!/<OFX>/i.test(text)) return null;
  const kind = /<CREDITCARDMSGSRSV1>|<CCSTMTRS>/i.test(text) ? "card" : /<BANKMSGSRSV1>|<STMTRS>/i.test(text) ? "bank" : "unknown";
  const txs: OfxTx[] = [];
  const re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const b = m[1];
    const date = day(tag(b, "DTPOSTED"));
    const amount = num(tag(b, "TRNAMT"));
    if (!date || !Number.isFinite(amount)) continue;
    const name = clean(tag(b, "NAME")), memo = clean(tag(b, "MEMO"));
    const description = (memo && name && !memo.includes(name) ? `${name} ${memo}` : memo || name || "Sem descrição").slice(0, 200);
    txs.push({ fitid: tag(b, "FITID"), date, amount: Math.round(amount * 100) / 100, description });
  }
  const lb = /<LEDGERBAL>([\s\S]*?)(?=<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>|<\/CCSTMTRS>)/i.exec(text)?.[1] ?? "";
  const bal = num(tag(lb, "BALAMT"));
  return {
    kind, txs,
    balance: Number.isFinite(bal) ? bal : null,
    balanceDate: day(tag(lb, "DTASOF")),
    start: day(tag(text, "DTSTART")), end: day(tag(text, "DTEND")),
  };
}
