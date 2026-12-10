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
