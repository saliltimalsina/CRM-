import { z } from "zod";

// Models write numbers as "4,000", "Rs. 4000", "4k" or "1.5 lakh"; accept them all.
export function parseLooseNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let text = value.toLowerCase().replace(/rs\.?|npr|रु\.?|रू\.?|,|\s/g, "");
  text = text.replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  let multiplier = 1;
  if (/(lakh|lac|लाख)$/.test(text)) {
    multiplier = 100000;
    text = text.replace(/(lakh|lac|लाख)$/, "");
  } else if (/(k|hajar|hazar|हजार)$/.test(text)) {
    multiplier = 1000;
    text = text.replace(/(k|hajar|hazar|हजार)$/, "");
  } else if (/(crore|करोड)$/.test(text)) {
    multiplier = 10000000;
    text = text.replace(/(crore|करोड)$/, "");
  }
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number * multiplier : null;
}

const looseNumber = z.unknown().transform((v) => parseLooseNumber(v));
const looseString = z
  .unknown()
  .transform((v) => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null));

export const INTENTS = ["sale", "quotation", "payment", "expense", "purchase", "supplier_payment", "khata_import", "customer", "product", "query", "chat"] as const;
export const QUERY_TYPES = [
  "dues",
  "sales_summary",
  "low_stock",
  "customer_balance",
  "top_products",
  "top_customers",
  "expenses_summary",
  "profit",
  "product_stock",
  "payables",
  "supplier_balance",
] as const;

// Models sometimes send a bare string or an array where an object belongs; coerce instead of failing the whole reply.
const asObject = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

const party = z.preprocess(
  (v) => (typeof v === "string" ? { name: v } : Array.isArray(v) ? asObject(v[0]) : asObject(v)),
  z
    .object({ name: looseString, as_written: looseString, phone: looseString })
    .partial()
    .nullable()
    .optional()
    .transform((v) => (v && (v.name || v.as_written) ? { name: (v.name ?? v.as_written)!, asWritten: v.as_written ?? null, phone: v.phone ?? null } : null)),
);

const item = z
  .object({
    name: looseString,
    qty: looseNumber,
    unit_price: looseNumber,
    line_total: looseNumber,
    discount: looseNumber,
    unit: looseString,
  })
  .partial()
  .transform((v) => ({
    name: v.name ?? null,
    qty: v.qty ?? null,
    unitPrice: v.unit_price ?? null,
    lineTotal: v.line_total ?? null,
    discount: v.discount ?? 0,
    unit: v.unit ?? null,
  }));

const entry = z
  .object({ name: looseString, phone: looseString, amount: looseNumber })
  .partial()
  .transform((v) => ({ name: v.name ?? null, phone: v.phone ?? null, amount: v.amount ?? null }));

export const aiOutputSchema = z
  .object({
    intent: z
      .unknown()
      .transform((v) => (typeof v === "string" ? v.toLowerCase().trim() : "chat"))
      .transform((v) => (INTENTS.includes(v as (typeof INTENTS)[number]) ? (v as (typeof INTENTS)[number]) : "chat")),
    reply: looseString,
    customer: party,
    supplier: party,
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v.filter((x) => asObject(x)) : asObject(v) ? [v] : []),
      z.array(item).transform((v) => v.filter((i) => i.name)),
    ),
    entries: z.preprocess(
      (v) => (Array.isArray(v) ? v.filter((x) => asObject(x)) : []),
      z.array(entry).transform((v) => v.filter((e) => e.name && e.amount !== null && e.amount > 0)),
    ),
    bill_discount: looseNumber,
    paid_amount: looseNumber,
    payment_method: looseString,
    amount: looseNumber,
    category: looseString,
    date: looseString,
    date_bs: looseString,
    due_date: looseString,
    note: looseString,
    product: z.preprocess(
      (v) => (typeof v === "string" ? { name: v } : asObject(v)),
      z
      .object({ name: looseString, sell_price: looseNumber, cost_price: looseNumber, stock: looseNumber, unit: looseString })
      .partial()
      .nullable()
      .optional()
      .transform((v) => (v?.name ? v : null)),
    ),
    query: z.preprocess(
      (v) => (typeof v === "string" ? { type: v } : asObject(v)),
      z
        .object({ type: looseString, period: looseString, name: looseString })
        .partial()
        .nullable()
        .optional()
        .transform((v) => (v?.type ? v : null)),
    ),
  })
  .partial();

export type AiOutput = z.infer<typeof aiOutputSchema>;

export function parseAiOutput(raw: unknown): AiOutput {
  const input = asObject(raw) ?? (Array.isArray(raw) ? asObject(raw[0]) : null) ?? {};
  const result = aiOutputSchema.safeParse(input);
  return result.success ? result.data : { intent: "chat" };
}
