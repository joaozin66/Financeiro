import { NextResponse } from "next/server";
import { createAdmin } from "@/lib/supabase/server";
import { loginEmail, USERNAME_RE } from "@/lib/text";

type Body = { email?: string; first?: string; last?: string; username?: string; password?: string; nChecking?: number; nCards?: number; hasInv?: boolean };

const clamp = (n: unknown, max: number) => Math.min(max, Math.max(0, Math.round(Number(n) || 0)));

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as Body;
  const first = (b.first ?? "").trim().slice(0, 60);
  const last = (b.last ?? "").trim().slice(0, 80);
  const username = (b.username ?? "").trim().toLowerCase();
  const password = b.password ?? "";
  if (!first) return NextResponse.json({ error: "Informe seu nome." }, { status: 400 });
  if (!USERNAME_RE.test(username)) return NextResponse.json({ error: "Usuário: de 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado, sem espaço." }, { status: 400 });
  if (password.length < 8) return NextResponse.json({ error: "A senha precisa ter pelo menos 8 caracteres." }, { status: 400 });
  const nChecking = clamp(b.nChecking, 5), nCards = clamp(b.nCards, 5);
  const recovery = (b.email ?? "").trim().toLowerCase();
  if (recovery && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recovery)) return NextResponse.json({ error: "O email de recuperação não parece válido." }, { status: 400 });

  const db = createAdmin();
  const { data: taken } = await db.from("profiles").select("user_id").eq("username", username).maybeSingle();
  if (taken) return NextResponse.json({ error: "Esse usuário já existe. Escolha outro." }, { status: 409 });

  const { data, error } = await db.auth.admin.createUser({
    email: recovery || loginEmail(username), password, email_confirm: true,
    user_metadata: { first_name: first, last_name: last, username },
  });
  if (error || !data.user) {
    const dup = /already|registered|exists/i.test(error?.message ?? "");
    return NextResponse.json({ error: dup ? (recovery ? "Esse usuário ou esse email já está em uso." : "Esse usuário já existe. Escolha outro.") : `Não deu para criar a conta: ${error?.message}` }, { status: dup ? 409 : 500 });
  }
  const uid = data.user.id;
  const { error: pe } = await db.from("profiles").insert({
    user_id: uid, first_name: first, last_name: last, username, import_mode: "ofx",
    n_checking: nChecking, n_cards: nCards, has_investments: !!b.hasInv,
  });
  if (pe) { await db.auth.admin.deleteUser(uid); return NextResponse.json({ error: `Não deu para criar a conta: ${pe.message}` }, { status: 500 }); }

  // Contas manuais, que recebem os arquivos OFX. O nome pode ser trocado depois em Ajustes.
  const accs = [
    ...Array.from({ length: nChecking }, (_, i) => ({ name: nChecking > 1 ? `Conta corrente ${i + 1}` : "Conta corrente", type: "BANK" })),
    ...Array.from({ length: nCards }, (_, i) => ({ name: nCards > 1 ? `Cartão de crédito ${i + 1}` : "Cartão de crédito", type: "CREDIT" })),
  ].map((a) => ({ ...a, id: `man-${crypto.randomUUID()}`, user_id: uid, item_id: null, manual: true, balance: null, updated_at: new Date().toISOString() }));
  if (accs.length) await db.from("accounts").insert(accs);
  return NextResponse.json({ ok: true });
}
