"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function Login() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("saiu") === "todos" ? "Você saiu da conta em todos os aparelhos." : q.get("saiu") ? "Você saiu da conta. Para voltar, entre com seu email e senha." : q.get("trocar") ? "Entre com a outra conta." : "";
    if (t) { const id = setTimeout(() => setMsg({ t }), 0); return () => clearTimeout(id); }
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const sb = createClient();
    if (mode === "in") {
      const { error } = await sb.auth.signInWithPassword({ email, password: pass });
      if (error) setMsg({ t: "Email ou senha incorretos.", err: true });
      else window.location.href = "/";
    } else {
      const { data, error } = await sb.auth.signUp({
        email, password: pass, options: { emailRedirectTo: window.location.origin },
      });
      if (error) setMsg({ t: error.message, err: true });
      else if (data.session) window.location.href = "/";
      else setMsg({ t: "Conta criada. Abra o link que enviamos para o seu email e depois entre aqui." });
    }
    setBusy(false);
  }

  return (
    <main className="login">
      <h1>Minhas finanças</h1>
      <p className="sub">Seus lançamentos chegam do banco sozinhos. Você só diz para que foi cada um.</p>
      <form onSubmit={submit}>
        <label className="field">Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">Senha
          <input type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={8} required value={pass} onChange={(e) => setPass(e.target.value)} />
        </label>
        <button className="btn" style={{ width: "100%", marginTop: 8 }} disabled={busy}>
          {mode === "in" ? "Entrar" : "Criar conta"}
        </button>
      </form>
      {msg && <p className={`msg${msg.err ? " err" : ""}`}>{msg.t}</p>}
      <p className="sub" style={{ marginTop: 20 }}>
        {mode === "in" ? "Primeira vez aqui? " : "Já tem conta? "}
        <button className="link" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(null); }}>
          {mode === "in" ? "Criar conta" : "Entrar"}
        </button>
      </p>
    </main>
  );
}
