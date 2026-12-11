/** Deixa a descrição comparável: "Uber *Trip 1234" e "UBER TRIP 98" viram "uber trip". */
export function normalize(desc: string) {
  return desc
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[0-9]/g, " ")
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Lançamentos anteriores a esta data são ignorados na importação e no app. */
export const IMPORT_START = "2026-10-01";

/** O saldo da conta corrente é controlado a partir desta data (saldo inicial). */
export const BALANCE_START = "2026-11-01";

/** Usuário (sem email) vira um endereço interno só para o login; nenhum email é enviado para ele. */
export const USER_DOMAIN = "u.financeiro-three-sandy.vercel.app";
export const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;
export const loginEmail = (userOrEmail: string) => {
  const v = userOrEmail.trim().toLowerCase();
  return v.includes("@") ? v : `${v}@${USER_DOMAIN}`;
};
