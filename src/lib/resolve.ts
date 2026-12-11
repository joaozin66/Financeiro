import type { SupabaseClient } from "@supabase/supabase-js";
import { loginEmail } from "./text";

/** Usuário ou email → email de login. O usuário pode ter um email de recuperação no lugar do endereço interno. */
export async function resolveLogin(admin: SupabaseClient, userOrEmail: string): Promise<string> {
  const v = userOrEmail.trim().toLowerCase();
  if (v.includes("@")) return v;
  const { data } = await admin.from("profiles").select("user_id").eq("username", v).maybeSingle();
  if (!data) return loginEmail(v);
  const { data: u } = await admin.auth.admin.getUserById(data.user_id as string);
  return u.user?.email ?? loginEmail(v);
}
