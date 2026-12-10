import { NextResponse } from "next/server";
import { createAdmin, getUser } from "@/lib/supabase/server";
import { getItem, syncUser } from "@/lib/pluggy";

/** Guarda uma conexão (Item da Pluggy) e já puxa os lançamentos. */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta primeiro." }, { status: 401 });
  const { itemId } = await req.json().catch(() => ({}));
  if (typeof itemId !== "string" || !/^[0-9a-f-]{36}$/i.test(itemId.trim())) {
    return NextResponse.json({ error: "Esse Item ID não parece válido." }, { status: 400 });
  }
  const db = createAdmin();
  try {
    const id = itemId.trim();
    const { data: owner } = await db.from("items").select("user_id").eq("id", id).maybeSingle();
    if (owner && owner.user_id !== user.id) {
      return NextResponse.json({ error: "Essa conexão pertence a outro usuário." }, { status: 403 });
    }
    const info = await getItem(id);
    const { error } = await db.from("items").upsert({
      id, user_id: user.id, status: info.status, connector_name: info.connector?.name ?? null,
    });
    if (error) throw error;
    const result = await syncUser(db, user.id);
    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta primeiro." }, { status: 401 });
  const { itemId } = await req.json().catch(() => ({}));
  const { error } = await createAdmin().from("items").delete().eq("id", itemId).eq("user_id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
