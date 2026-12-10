/** Traduz a categoria que o banco/Pluggy envia (em inglês) para uma das categorias do app. */
const MAP: [RegExp, string][] = [
  [/credit card payment/, "Transferência entre contas"],
  [/same person transfer/, "Transferência entre contas"],
  [/tax/, "Impostos e taxas"],
  [/proceeds|dividend|interest(s)? (earned|received)|yield/, "Rendimentos"],
  [/fixed income|variable income|investment|mutual fund|pension|savings/, "Transferência entre contas"],
  [/interests charged|late payment|overdraft|bank fee|fees|loan/, "Juros e tarifas"],
  [/salary|payroll/, "Salário"],
  [/income|retirement|refund|cashback/, "Outras receitas"],
  [/grocer|supermarket/, "Mercado"],
  [/eating out|restaurant|food delivery|delivery|bakery|coffee/, "Alimentação fora"],
  [/taxi|ride|transport|gas station|fuel|parking|toll|vehicle|automotive/, "Transporte"],
  [/rent|housing|condo|mortgage/, "Moradia"],
  [/electric|water|telecom|internet|mobile|phone|utilities|gas/, "Contas da casa"],
  [/health|pharmac|hospital|clinic|dentist|medical/, "Saúde"],
  [/streaming|digital service|software|subscription/, "Assinaturas"],
  [/education|school|university|course|book/, "Educação"],
  [/leisure|entertainment|ticket|travel|accomodation|accommodation|airline|hotel|sport|game/, "Lazer"],
  [/shopping|clothing|electronic|houseware|marketplace|store/, "Compras"],
];

export const CATEGORY_PT: Record<string, string> = {
  "Proceeds interests and dividends": "Rendimentos e dividendos",
  "Interests charged": "Juros cobrados",
  "Same person transfer": "Transferência entre suas contas",
  Transfers: "Transferências",
  "Late payment and overdraft costs": "Atraso e cheque especial",
  "Income taxes": "Imposto de renda",
  "Fixed income": "Renda fixa",
  Investments: "Investimentos",
  "Tax on financial operations": "IOF",
  "Bank fees": "Tarifas bancárias",
  "Taxes on investments": "Impostos sobre investimentos",
  "Automatic investment": "Investimento automático",
  "Credit card payment": "Pagamento de fatura",
  Groceries: "Mercado",
  "Eating out": "Restaurantes",
  "Food delivery": "Delivery",
  Shopping: "Compras",
  "Online shopping": "Compras online",
  Transportation: "Transporte",
  "Taxi and ride-hailing": "Táxi e aplicativos",
  "Gas stations": "Combustível",
  Health: "Saúde",
  Pharmacy: "Farmácia",
  Salary: "Salário",
  Income: "Receita",
  Leisure: "Lazer",
  Education: "Educação",
  Housing: "Moradia",
  Rent: "Aluguel",
  Electricity: "Energia",
  Water: "Água",
  Telecommunications: "Telefone e internet",
  Streaming: "Streaming",
  "Digital services": "Serviços digitais",
  Travel: "Viagem",
};

export const ptCategory = (c: string | null) => (c ? CATEGORY_PT[c] ?? c : null);

export function suggestName(pluggyCategory: string | null): string | null {
  if (!pluggyCategory) return null;
  const c = pluggyCategory.toLowerCase();
  for (const [re, name] of MAP) if (re.test(c)) return name;
  return null;
}
