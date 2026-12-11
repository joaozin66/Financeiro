import { NextResponse } from "next/server";
import { createAdmin, getUser } from "@/lib/supabase/server";
import { loginEmail } from "@/lib/text";

// Define (ou tira) o email de recuperação de senha de quem entrou por usuário.
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta primeiro." }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { email?: string };
  const db = createAdmin();
  const { data: pf } = await db.from("profiles").select("username").eq("user_id", user.id).maybeSingle();
  const e = (b.email ?? "").trim().toLowerCase();
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return NextResponse.json({ error: "Esse email não parece válido." }, { status: 400 });
  if (!e && !pf?.username) return NextResponse.json({ error: "Sua conta entra por email; ele não pode ficar vazio." }, { status: 400 });
  const next = e || loginEmail(pf!.username as string);
  const { error } = await db.auth.admin.updateUserById(user.id, { email: next, email_confirm: true });
  if (error) return NextResponse.json({ error: /already|registered|exists/i.test(error.message) ? "Esse email já está em outra conta." : error.message }, { status: 400 });
  return NextResponse.json({ ok: true, email: e || null });
}
