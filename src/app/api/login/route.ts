import { NextResponse } from "next/server";
import { createAdmin, createClient } from "@/lib/supabase/server";
import { resolveLogin } from "@/lib/resolve";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { user?: string; password?: string };
  if (!b.user || !b.password) return NextResponse.json({ error: "Informe usuário e senha." }, { status: 400 });
  const email = await resolveLogin(createAdmin(), b.user);
  const sb = await createClient();
  const { error } = await sb.auth.signInWithPassword({ email, password: b.password });
  if (error) return NextResponse.json({ error: "Usuário ou senha incorretos." }, { status: 401 });
  return NextResponse.json({ ok: true });
}
