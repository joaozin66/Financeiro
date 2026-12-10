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
