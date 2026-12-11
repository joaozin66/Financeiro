"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { loginEmail, USERNAME_RE } from "@/lib/text";

export default function Login() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [nChecking, setNChecking] = useState(1);
  const [nCards, setNCards] = useState(1);
  const [hasInv, setHasInv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; err?: boolean } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get("saiu") === "todos" ? "Você saiu da conta em todos os aparelhos." : q.get("saiu") ? "Você saiu da conta. Para voltar, entre com seu usuário e senha." : q.get("trocar") ? "Entre com a outra conta." : "";
    if (t) { const id = setTimeout(() => setMsg({ t }), 0); return () => clearTimeout(id); }
  }, []);

  async function signIn(u: string, p: string) {
    const { error } = await createClient().auth.signInWithPassword({ email: loginEmail(u), password: p });
    if (error) { setMsg({ t: "Usuário ou senha incorretos.", err: true }); return false; }
    window.location.href = "/";
    return true;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === "in") { await signIn(user, pass); return; }
      const u = user.trim().toLowerCase();
      if (!USERNAME_RE.test(u)) { setMsg({ t: "Usuário: de 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado, sem espaço.", err: true }); return; }
      const r = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ first, last, username: u, password: pass, nChecking, nCards, hasInv }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ t: j.error ?? "Não deu para criar a conta. Tente de novo.", err: true }); return; }
      setMsg({ t: "Conta criada. Entrando…" });
      await signIn(u, pass);
    } catch {
      setMsg({ t: "Sem conexão com o servidor. Confira a internet e tente de novo.", err: true });
    } finally {
      setBusy(false);
    }
  }

  const nums = [0, 1, 2, 3, 4, 5];
  return (
    <main className="login">
      <span className="hd-k">Controle financeiro</span>
      <h1>{mode === "in" ? "Entrar" : "Criar cadastro"}</h1>
      <p className="sub">{mode === "in" ? "Seus lançamentos organizados; você só diz para que foi cada um." : "Leva um minuto. Depois é só importar o extrato e a fatura."}</p>
      <form onSubmit={submit}>
        {mode === "up" && (
          <div className="lg-2">
            <label className="field">Nome
              <input type="text" autoComplete="given-name" required value={first} onChange={(e) => setFirst(e.target.value)} />
            </label>
            <label className="field">Sobrenome
              <input type="text" autoComplete="family-name" value={last} onChange={(e) => setLast(e.target.value)} />
            </label>
          </div>)}
        <label className="field">{mode === "in" ? "Usuário ou email" : "Usuário (para entrar)"}
          <input type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} placeholder={mode === "up" ? "ex.: maria.silva" : ""} />
        </label>
        <label className="field">Senha
          <input type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={8} required value={pass} onChange={(e) => setPass(e.target.value)} />
        </label>
        {mode === "up" && (<>
          <div className="lg-2">
            <label className="field">Quantas contas correntes?
              <select value={nChecking} onChange={(e) => setNChecking(Number(e.target.value))}>{nums.map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
            <label className="field">Quantos cartões de crédito?
              <select value={nCards} onChange={(e) => setNCards(Number(e.target.value))}>{nums.map((n) => <option key={n} value={n}>{n}</option>)}</select>
            </label>
          </div>
          <fieldset className="lg-f">
            <legend>Tem investimentos?</legend>
            <label><input type="radio" name="inv" checked={hasInv} onChange={() => setHasInv(true)} /> Sim</label>
            <label><input type="radio" name="inv" checked={!hasInv} onChange={() => setHasInv(false)} /> Não</label>
          </fieldset>
          <fieldset className="lg-f">
            <legend>Como os lançamentos chegam</legend>
            <label><input type="checkbox" checked readOnly /> Importar extrato e fatura em arquivo OFX</label>
            <span className="tag">O OFX se baixa no app ou no site do banco. Integração automática com o banco: em breve.</span>
          </fieldset>
          <p className="tag lg-w">Fase de teste: o cadastro não usa email. Se esquecer a senha, não há como recuperar sozinho; guarde-a bem.</p>
        </>)}
        <button className="btn" style={{ width: "100%", marginTop: 8 }} disabled={busy}>
          {busy ? "Aguarde…" : mode === "in" ? "Entrar" : "Criar cadastro"}
        </button>
      </form>
      {msg && <p className={`msg${msg.err ? " err" : ""}`} role="status">{msg.t}</p>}
      <p className="sub" style={{ marginTop: 20 }}>
        {mode === "in" ? "Primeira vez aqui? " : "Já tem cadastro? "}
        <button className="link" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(null); }}>
          {mode === "in" ? "Criar cadastro" : "Entrar"}
        </button>
      </p>
    </main>
  );
}
