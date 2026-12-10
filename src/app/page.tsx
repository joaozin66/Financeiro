import { Suspense } from "react";
import { connection } from "next/server";
import FinanceApp from "@/components/FinanceApp";

async function Live() {
  await connection(); // gerada na hora, com os dados do usuário
  return <FinanceApp />;
}

export default function Home() {
  return (
    <Suspense fallback={<div className="app"><div className="empty">Carregando…</div></div>}>
      <Live />
    </Suspense>
  );
}
