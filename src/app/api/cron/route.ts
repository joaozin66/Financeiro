import { NextResponse } from "next/server";
import { createAdmin } from "@/lib/supabase/server";
import { syncUser } from "@/lib/pluggy";

export const maxDuration = 60;

/** A Vercel chama esta rota uma vez por dia (veja vercel.json). */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "não autorizado" }, { status: 401 });
  }
  const db = createAdmin();
  const { data: items } = await db.from("items").select("user_id");
  const users = [...new Set((items ?? []).map((i) => i.user_id as string))];
  const results: Record<string, unknown> = {};
  for (const u of users) {
    try { results[u] = await syncUser(db, u); } catch (e) { results[u] = { error: (e as Error).message }; }
  }
  return NextResponse.json(results);
}
