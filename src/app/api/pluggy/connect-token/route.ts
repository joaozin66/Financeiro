import { NextResponse } from "next/server";
import { getUser } from "@/lib/supabase/server";
import { createConnectToken } from "@/lib/pluggy";

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta primeiro." }, { status: 401 });
  try {
    const body = await req.json().catch(() => ({}));
    const token = await createConnectToken(typeof body.itemId === "string" ? body.itemId : undefined);
    return NextResponse.json({ token });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
