"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { USERNAME_RE } from "@/lib/text";

export default function Login() {
  const [mode, setMode] = useState<"in" | "up" | "forgot" | "reset">("in");
  const [email, setEmail] = useState("");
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
    // Link de nova senha: o Supabase volta com os tokens no endereço (#access_token=…&type=recovery).
    const h = new URLSearchParams(window.location.hash.slice(1));
    if (h.get("type") === "recovery" && h.get("access_token") && h.get("refresh_token")) {
      createClient().auth.setSession({ access_token: h.get("access_token")!, refresh_token: h.get("refresh_token")! }).then(({ error }) => {
        history.replaceState(null, "", "/login");
        if (error) setMsg({ t: "Esse link de nova senha venceu ou já foi usado. Peça outro em \"Esqueci minha senha\".", err: true });
        else { setMode("reset"); setMsg({ t: "Escolha sua senha nova." }); }
      });
      return;
    }
    if (h.get("error_description")) { const id = setTimeout(() => setMsg({ t: "Esse link de nova senha venceu ou já foi usado. Peça outro em \"Esqueci minha senha\".", err: true }), 0); return () => clearTimeout(id); }
    const q = new URLSearchParams(window.location.search);
    const t = q.get("saiu") === "todos" ? "Você saiu da conta em todos os aparelhos." : q.get("saiu") ? "Você saiu da conta. Para voltar, entre com seu usuário e senha." : q.get("trocar") ? "Entre com a outra conta." : "";
    if (t) { const id = setTimeout(() => setMsg({ t }), 0); return () => clearTimeout(id); }
  }, []);

  async function signIn(u: string, p: string) {
    const r = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user: u, password: p }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); setMsg({ t: j.error ?? "Usuário ou senha incorretos.", err: true }); return false; }
    window.location.href = "/";
    return true;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === "in") { await signIn(user, pass); return; }
      if (mode === "forgot") {
        const r = await fetch("/api/recover", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) setMsg({ t: j.error ?? "Não deu para pedir a nova senha. Tente de novo.", err: true });
        else if (j.noEmail) setMsg({ t: "Esse usuário não cadastrou email de recuperação. Peça a quem administra o site para trocar a senha. Depois de entrar, cadastre um email em Ajustes.", err: true });
        else setMsg({ t: "Se esse usuário tiver email de recuperação, mandamos agora um link para criar uma senha nova. Confira a caixa de entrada e o spam; o link vale por 1 hora." });
        return;
      }
      if (mode === "reset") {
        if (pass.length < 8) { setMsg({ t: "A senha nova precisa ter pelo menos 8 caracteres.", err: true }); return; }
        const { error } = await createClient().auth.updateUser({ password: pass });
        if (error) { setMsg({ t: `Não deu para salvar a senha nova: ${error.message}`, err: true }); return; }
        setMsg({ t: "Senha nova salva. Entrando…" });
        window.location.href = "/";
        return;
      }
      const u = user.trim().toLowerCase();
      if (!USERNAME_RE.test(u)) { setMsg({ t: "Usuário: de 3 a 30 letras minúsculas, números, ponto, hífen ou sublinhado, sem espaço.", err: true }); return; }
      const r = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ first, last, username: u, email, password: pass, nChecking, nCards, hasInv }) });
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
      <h1>{mode === "in" ? "Entrar" : mode === "up" ? "Criar cadastro" : mode === "forgot" ? "Esqueci minha senha" : "Senha nova"}</h1>
      <p className="sub">{mode === "in" ? "Seus lançamentos organizados; você só diz para que foi cada um." : mode === "up" ? "Leva um minuto. Depois é só importar o extrato e a fatura." : mode === "forgot" ? "Informe seu usuário ou email. Mandamos um link para o email de recuperação cadastrado." : "Digite a senha nova que você vai usar para entrar."}</p>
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
        {mode !== "reset" && <label className="field">{mode === "up" ? "Usuário (para entrar)" : "Usuário ou email"}
          <input type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} placeholder={mode === "up" ? "ex.: maria.silva" : ""} />
        </label>}
        {mode !== "forgot" && <label className="field">{mode === "reset" ? "Senha nova (mínimo 8 caracteres)" : "Senha"}
          <input type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} minLength={8} required value={pass} onChange={(e) => setPass(e.target.value)} />
        </label>}
        {mode === "in" && <button type="button" className="link lg-fg" onClick={() => { setMode("forgot"); setMsg(null); }}>Esqueci minha senha</button>}
        {mode === "up" && (<>
          <label className="field">Email para recuperar a senha (opcional)
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="só usado se você esquecer a senha" />
          </label>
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
          <p className="tag lg-w">Sem email de recuperação, quem esquecer a senha precisa pedir ajuda a quem administra o site. Dá para cadastrar o email depois, em Ajustes.</p>
        </>)}
        <button className="btn" style={{ width: "100%", marginTop: 8 }} disabled={busy}>
          {busy ? "Aguarde…" : mode === "in" ? "Entrar" : mode === "up" ? "Criar cadastro" : mode === "forgot" ? "Mandar link de senha nova" : "Salvar senha nova"}
        </button>
      </form>
      {msg && <p className={`msg${msg.err ? " err" : ""}`} role="status">{msg.t}</p>}
      <p className="sub" style={{ marginTop: 20 }}>
        {mode === "in" ? "Primeira vez aqui? " : mode === "reset" ? "" : "Lembrou ou já tem cadastro? "}
        {mode !== "reset" && <button className="link" onClick={() => { setMode(mode === "in" ? "up" : "in"); setMsg(null); }}>
          {mode === "in" ? "Criar cadastro" : "Entrar"}
        </button>}
      </p>
    </main>
  );
}
