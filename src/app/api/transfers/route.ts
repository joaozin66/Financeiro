import { NextResponse } from "next/server";
import { createAdmin, getUser } from "@/lib/supabase/server";
import { detectTransfers } from "@/lib/transfers";

export const maxDuration = 60;

export async function POST() {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Entre na sua conta primeiro." }, { status: 401 });
  try {
    return NextResponse.json(await detectTransfers(createAdmin(), user.id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
