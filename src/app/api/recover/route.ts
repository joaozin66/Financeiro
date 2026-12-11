import { NextResponse } from "next/server";
import { createClient as createPlain } from "@supabase/supabase-js";
import { createAdmin } from "@/lib/supabase/server";
import { resolveLogin } from "@/lib/resolve";
import { USER_DOMAIN } from "@/lib/text";

// Envia o link de nova senha para o email de recuperação. Quem não cadastrou email recebe a orientação de pedir ajuda.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { user?: string };
  if (!b.user?.trim()) return NextResponse.json({ error: "Informe seu usuário ou email." }, { status: 400 });
  const email = await resolveLogin(createAdmin(), b.user);
  if (email.endsWith(`@${USER_DOMAIN}`)) {
    return NextResponse.json({ noEmail: true });
  }
  const origin = new URL(req.url).origin;
  const sb = createPlain(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { flowType: "implicit", persistSession: false } });
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: `${origin}/login` });
  if (error && /rate|limit/i.test(error.message)) return NextResponse.json({ error: "Muitos pedidos de nova senha agora. Espere uma hora e tente de novo." }, { status: 429 });
  // Mesmo em erro, não dizemos se o usuário existe.
  return NextResponse.json({ ok: true });
}
