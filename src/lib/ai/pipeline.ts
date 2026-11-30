import { all } from "../db";
import { addDays, formatBS, formatDateBoth, formatMoney, formatQty, isISODate, todayISO, toPaisa, toRupees, whatsappLink } from "../format";
import { asPaymentMethod, PAYMENT_METHOD_LABELS, type PaymentMethod } from "../services/core";
import { getCustomer, listCustomers, type CustomerWithTotals } from "../services/customers";
import { normalizeCategory } from "../services/expenses";
import { listProducts, type ProductWithStats } from "../services/products";
import { listSuppliers, totalPayable, type SupplierWithTotals } from "../services/suppliers";
import {
  duesList,
  expensesByCategory,
  lowStock,
  PERIOD_LABELS,
  summary,
  topCustomers,
  topProducts,
  type Period,
} from "../services/reports";
import { getShop } from "../services/shop";
import { mockModel } from "./mock";
import NepaliDate from "nepali-date-converter";
import { bestMatch, normalizeName, rankMatches, splitAliases } from "./match";
import { systemPrompt, type PromptContext } from "./prompt";
import { aiConfig, AiUnavailableError, chat, extractJson, transcribe, type ChatMessage } from "./providers";
import { parseAiOutput, type AiOutput } from "./schema";
import type { AiResult, CustomerRef, Draft, DraftItem, HistoryTurn, SupplierRef } from "./types";

export type AiFile = { id: number; name: string; mime: string; bytes: Buffer };

export type AiRequest = {
  shopId: number;
  role: "owner" | "staff";
  text: string;
  files: AiFile[];
  history: HistoryTurn[];
};

const MAX_IMAGES = 3;
const MAX_DOC_CHARS = 8000;

function pickRelevant<T>(text: string, items: T[], names: (item: T) => string[], limit: number, recent: T[]) {
  if (items.length <= limit) return items;
  const words = text
    .split(/[\s,.;:!?]+/)
    .filter((w) => w.length >= 2)
    .slice(0, 60);
  const scored = new Map<T, number>();
  for (const word of words) {
    for (const match of rankMatches(word, items, names)) {
      scored.set(match.item, Math.max(scored.get(match.item) ?? 0, match.score));
    }
  }
  const picked = [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([item]) => item);
  for (const item of recent) if (!picked.includes(item)) picked.push(item);
  return picked.slice(0, limit);
}

function buildContext(shopId: number, text: string): { prompt: PromptContext; customers: CustomerWithTotals[]; products: ProductWithStats[]; suppliers: SupplierWithTotals[] } {
  const shop = getShop(shopId);
  const customers = listCustomers(shopId, { sort: "recent" });
  const products = listProducts(shopId);
  const suppliers = listSuppliers(shopId);
  const today = todayISO();
  const customersForPrompt = pickRelevant(text, customers, (c) => [c.name], 40, customers.slice(0, 15));
  const productsForPrompt = pickRelevant(text, products, (p) => [p.name, ...splitAliases(p.aliases)], 80, products.slice(0, 30));
  return {
    customers,
    products,
    suppliers,
    prompt: {
      shopName: shop.name,
      todayAD: today,
      todayBS: formatBS(today),
      customers: customersForPrompt.map((c) => ({ name: c.name, phone: c.phone, balance: toRupees(c.balance) })),
      products: productsForPrompt.map((p) => ({ name: p.name, aliases: p.aliases, price: toRupees(p.sell_price), stock: p.stock, unit: p.unit, packUnit: p.pack_unit, packSize: p.pack_size })),
      suppliers: suppliers.slice(0, 30).map((su) => ({ name: su.name, owed: toRupees(Math.max(0, su.balance)) })),
    },
  };
}

function ambiguousRef(name: string, phone: string | null, people: CustomerWithTotals[]): CustomerRef {
  return { id: null, name, phone, balance: null, status: "ambiguous", candidates: people.map((c) => ({ id: c.id, name: c.name, phone: c.phone })) };
}

// The model sometimes "helpfully" expands "Ram" to one of two Rams. Re-check against what the owner actually wrote.
function sameFirstNameRivals(written: string, customers: CustomerWithTotals[]) {
  const words = normalizeName(written).split(" ").filter(Boolean);
  if (words.length !== 1) return [];
  return customers.filter((c) => normalizeName(c.name).split(" ")[0] === words[0]);
}

function resolveCustomerRef(
  input: { name: string; asWritten?: string | null; phone: string | null } | null,
  customers: CustomerWithTotals[],
  userText = "",
): CustomerRef | null {
  if (!input?.name) return null;
  const phoneDigits = input.phone?.replace(/\D/g, "");
  if (phoneDigits && phoneDigits.length >= 7) {
    const byPhone = customers.find((c) => c.phone?.replace(/\D/g, "").endsWith(phoneDigits.slice(-10)));
    if (byPhone) return { id: byPhone.id, name: byPhone.name, phone: byPhone.phone, balance: toRupees(byPhone.balance), status: "matched", candidates: [] };
  }
  const { match, candidates } = bestMatch(input.name, customers, (c) => [c.name]);
  if (match) {
    const c = match.item;
    const written = input.asWritten ?? "";
    const writtenRivals = written ? sameFirstNameRivals(written, customers) : [];
    if (writtenRivals.length > 1) return ambiguousRef(written, input.phone, writtenRivals);
    // No "as written" from the model: if the owner's text never names the surname, two same-first-name customers are a tie.
    if (!written && userText) {
      const text = ` ${normalizeName(userText)} `;
      const full = normalizeName(c.name);
      const first = full.split(" ")[0];
      if (!text.includes(` ${full} `) && text.includes(` ${first} `)) {
        const rivals = customers.filter((x) => normalizeName(x.name).split(" ")[0] === first);
        if (rivals.length > 1) return ambiguousRef(first.charAt(0).toUpperCase() + first.slice(1), input.phone, rivals);
      }
    }
    return { id: c.id, name: c.name, phone: c.phone, balance: toRupees(c.balance), status: "matched", candidates: [] };
  }
  const strong = candidates.filter((m) => m.score >= 0.7);
  return {
    id: null,
    name: input.name,
    phone: input.phone,
    balance: null,
    status: strong.length ? "ambiguous" : "new",
    candidates: strong.map((m) => ({ id: m.item.id, name: m.item.name, phone: m.item.phone })),
  };
}

function resolveItems(items: NonNullable<AiOutput["items"]>, products: ProductWithStats[], priceKind: "sell" | "cost") {
  const warnings: string[] = [];
  const resolved = items
    .filter((item) => item.name)
    .map((item) => {
      const qty = item.qty && item.qty > 0 ? item.qty : 1;
      const { match } = bestMatch(item.name!, products, (p) => [p.name, ...splitAliases(p.aliases)], 0.8);
      const product = match?.item;
      const byPack = !!product && isPackUnit(item.unit, product);
      const factor = byPack ? product!.pack_size! : 1;
      let unitPrice: number | null = null;
      if (item.unitPrice !== null && item.unitPrice >= 0) unitPrice = item.unitPrice;
      // Kept unrounded: "3 pens 100" must total exactly Rs 100, not 3 × 33.33.
      else if (item.lineTotal !== null && item.lineTotal >= 0) unitPrice = item.lineTotal / qty;
      else if (product) unitPrice = toRupees(priceKind === "sell" ? product.sell_price : product.cost_price) * factor;
      if (unitPrice === null) {
        unitPrice = 0;
        warnings.push(`No price found for ${item.name}. Please fill it in.`);
      }
      if (product && priceKind === "sell" && product.stock < qty * factor) {
        warnings.push(`${product.name}: only ${formatQty(product.stock)} ${product.unit} in stock.`);
      }
      return {
        productId: product?.id ?? null,
        name: product?.name ?? tidyName(item.name!),
        qty,
        unitPrice,
        discount: Math.max(0, item.discount ?? 0),
        status: product ? ("matched" as const) : ("new" as const),
        stock: product?.stock ?? null,
        unit: product?.unit ?? null,
        byPack,
        packUnit: byPack ? product!.pack_unit : null,
        packSize: byPack ? product!.pack_size : null,
      } satisfies DraftItem;
    });
  return { items: resolved, warnings };
}

const PACK_WORDS: Record<string, string[]> = {
  carton: ["carton", "cartoon", "ctn", "kartun"],
  box: ["box", "baksa", "dabba"],
  dozen: ["dozen", "darjan", "dz"],
  bora: ["bora", "bori", "sack", "bag"],
  packet: ["packet", "pkt", "poka"],
};

// "2 carton noodles" uses the product's pack only when the word matches its pack unit.
function isPackUnit(unit: string | null | undefined, product: ProductWithStats) {
  if (!unit || !product.pack_unit || !product.pack_size) return false;
  const said = normalizeName(unit);
  const pack = normalizeName(product.pack_unit);
  if (said === pack || said.replace(/s$/, "") === pack.replace(/s$/, "")) return true;
  const group = Object.values(PACK_WORDS).find((words) => words.includes(pack));
  return !!group && group.includes(said.replace(/s$/, ""));
}

function resolveSupplierRef(name: string | null | undefined, suppliers: SupplierWithTotals[]): SupplierRef | null {
  if (!name?.trim()) return null;
  const { match, candidates } = bestMatch(name, suppliers, (su) => [su.name]);
  if (match) return { id: match.item.id, name: match.item.name, balance: toRupees(match.item.balance), status: "matched", candidates: [] };
  const strong = candidates.filter((m) => m.score >= 0.7);
  return { id: null, name: name.trim(), balance: null, status: strong.length ? "ambiguous" : "new", candidates: strong.map((m) => ({ id: m.item.id, name: m.item.name })) };
}

// "shirt" → "Shirt": AI echoes the owner's casing, which looks untidy on bills.
export function tidyName(name: string) {
  const trimmed = name.trim();
  return trimmed === trimmed.toLowerCase() ? trimmed.replace(/(^|\s)(\p{Ll})/gu, (_, space, letter) => space + letter.toUpperCase()) : trimmed;
}

function bsToAd(value: string | null | undefined) {
  const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec((value ?? "").trim().replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d))));
  if (!m) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 2070 || year > 2100) return null;
  try {
    const ad = new NepaliDate(year, month - 1, day).toJsDate();
    return `${ad.getFullYear()}-${String(ad.getMonth() + 1).padStart(2, "0")}-${String(ad.getDate()).padStart(2, "0")}`;
  } catch {
    return null;
  }
}

// BS dates are converted here, never by the model (vision models get them wrong). Future dates fall back to today.
function draftDate(output: Pick<AiOutput, "date" | "date_bs">) {
  const value = bsToAd(output.date_bs) ?? bsToAd(output.date) ?? output.date;
  return value && isISODate(value) && value <= addDays(todayISO(), 1) ? value : todayISO();
}

function method(value: string | null | undefined): PaymentMethod {
  const text = (value ?? "").toLowerCase();
  if (text.includes("esewa")) return "esewa";
  if (text.includes("khalti")) return "khalti";
  if (text.includes("fonepay") || text.includes("qr")) return "fonepay";
  if (text.includes("bank") || text.includes("transfer")) return "bank";
  if (text.includes("cheque") || text.includes("check")) return "cheque";
  return asPaymentMethod(text);
}

export function buildDraft(
  output: AiOutput,
  context: { customers: CustomerWithTotals[]; products: ProductWithStats[]; suppliers?: SupplierWithTotals[]; userText?: string },
): { draft: Draft | null; warnings: string[] } {
  const intent = output.intent ?? "chat";
  const items = output.items ?? [];
  switch (intent) {
    case "sale":
    case "quotation": {
      if (!items.length) return { draft: null, warnings: [] };
      const customer = resolveCustomerRef(output.customer ?? null, context.customers, context.userText);
      const { items: draftItems, warnings } = resolveItems(items, context.products, "sell");
      const discount = Math.max(0, output.bill_discount ?? 0);
      if (intent === "quotation") {
        return {
          draft: { type: "quotation", customer, items: draftItems, discount, date: draftDate(output), validUntil: output.due_date && isISODate(output.due_date) ? output.due_date : null, note: output.note ?? null },
          warnings,
        };
      }
      // Same per-line paisa rounding as the server, so "fully paid" is exactly the bill total.
      const total = (draftItems.reduce((sum, i) => sum + Math.round(i.qty * i.unitPrice * 100) - Math.round(i.discount * 100), 0) - Math.round(discount * 100)) / 100;
      const paidRaw = output.paid_amount;
      const paid = paidRaw === null || paidRaw === undefined ? total : Math.min(Math.max(paidRaw, 0), total);
      if (paid < total && !customer) warnings.push("Udhaaro needs a customer name. Add one or mark it fully paid.");
      return {
        draft: {
          type: "sale",
          customer,
          items: draftItems,
          discount,
          paid: Math.round(paid * 100) / 100,
          method: method(output.payment_method),
          date: draftDate(output),
          dueDate: output.due_date && isISODate(output.due_date) ? output.due_date : null,
          note: output.note ?? null,
        },
        warnings,
      };
    }
    case "payment": {
      const amount = output.amount ?? output.paid_amount ?? null;
      if (!amount || amount <= 0) return { draft: null, warnings: [] };
      const customer = resolveCustomerRef(output.customer ?? null, context.customers, context.userText);
      const warnings: string[] = [];
      if (!customer) warnings.push("Who paid? Choose the customer.");
      if (customer?.balance !== null && customer?.balance !== undefined && amount > customer.balance) {
        warnings.push(customer.balance > 0 ? `${customer.name} owes only ${formatMoney(toPaisa(customer.balance))}. The extra will be kept as advance.` : `${customer.name} owes nothing. This will be kept as advance.`);
      }
      return { draft: { type: "payment", customer, amount, method: method(output.payment_method), date: draftDate(output), note: output.note ?? null }, warnings };
    }
    case "expense": {
      const amount = output.amount ?? output.paid_amount ?? items.reduce((sum, i) => sum + (i.lineTotal ?? (i.unitPrice ?? 0) * (i.qty ?? 1)), 0);
      if (!amount || amount <= 0) return { draft: null, warnings: [] };
      return {
        draft: { type: "expense", category: normalizeCategory(output.category), amount, method: method(output.payment_method), date: draftDate(output), note: output.note ?? null },
        warnings: [],
      };
    }
    case "purchase": {
      if (!items.length) return { draft: null, warnings: [] };
      const { items: resolved, warnings } = resolveItems(items, context.products, "cost");
      const total = resolved.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
      const paid = output.paid_amount === null || output.paid_amount === undefined ? total : Math.min(Math.max(output.paid_amount, 0), total);
      return {
        draft: {
          type: "purchase",
          supplierName: output.supplier?.name ?? null,
          items: resolved.map((i) => ({ productId: i.productId, name: i.name, qty: i.qty, unitCost: i.unitPrice, status: i.status, byPack: i.byPack, packUnit: i.packUnit })),
          paid,
          date: draftDate(output),
          note: output.note ?? null,
        },
        warnings: warnings.filter((w) => !w.includes("in stock")),
      };
    }
    case "supplier_payment": {
      const amount = output.amount ?? output.paid_amount ?? null;
      if (!amount || amount <= 0) return { draft: null, warnings: [] };
      const supplier = resolveSupplierRef(output.supplier?.name ?? output.customer?.name, context.suppliers ?? []);
      const warnings: string[] = [];
      if (!supplier) warnings.push("Which supplier did you pay? Choose one.");
      else if (!supplier.id) warnings.push(`${supplier.name} is not in your suppliers. Record a stock purchase or old dues for them first.`);
      else if (supplier.balance !== null && amount > supplier.balance) {
        warnings.push(supplier.balance > 0 ? `You owe ${supplier.name} only ${formatMoney(toPaisa(supplier.balance))}.` : `You don't owe ${supplier.name} anything.`);
      }
      return { draft: { type: "supplier_payment", supplier, amount, method: method(output.payment_method), date: draftDate(output), note: output.note ?? null }, warnings };
    }
    case "khata_import": {
      const entries = (output.entries ?? []).map((e) => ({
        customer: resolveCustomerRef({ name: e.name!, phone: e.phone }, context.customers)!,
        amount: e.amount!,
      }));
      if (!entries.length) return { draft: null, warnings: [] };
      const warnings: string[] = [];
      const existing = entries.filter((e) => e.customer.status === "matched");
      if (existing.length) warnings.push(`Already in your customers: ${existing.map((e) => e.customer.name).join(", ")}. Their old udhaaro will be added on top of what they owe now.`);
      if (entries.some((e) => e.customer.status === "ambiguous")) warnings.push("Some names match more than one customer. Pick the right one.");
      return { draft: { type: "opening_balances", date: draftDate(output), entries }, warnings };
    }
    case "customer": {
      if (!output.customer?.name) return { draft: null, warnings: [] };
      const existing = resolveCustomerRef(output.customer, context.customers, context.userText);
      const warnings = existing?.status === "matched" ? [`${existing.name} is already in your customers.`] : [];
      return { draft: { type: "customer", name: output.customer.name, phone: output.customer.phone ?? null, address: null, notes: output.note ?? null }, warnings };
    }
    case "product": {
      const product = output.product ?? (items[0] ? { name: items[0].name, sell_price: items[0].unitPrice, cost_price: null, stock: items[0].qty, unit: null } : null);
      if (!product?.name) return { draft: null, warnings: [] };
      const { match } = bestMatch(product.name, context.products, (p) => [p.name, ...splitAliases(p.aliases)], 0.9);
      return {
        draft: {
          type: "product",
          name: match?.item.name ?? product.name,
          sellPrice: product.sell_price ?? (match ? toRupees(match.item.sell_price) : 0),
          costPrice: product.cost_price ?? (match ? toRupees(match.item.cost_price) : 0),
          // null = keep the current stock, so sales made before Save aren't overwritten.
          stock: product.stock ?? (match ? null : 0),
          unit: product.unit ?? match?.item.unit ?? "pcs",
        },
        warnings: match ? [`${match.item.name} already exists. Saving will update its price and stock.`] : [],
      };
    }
    default:
      return { draft: null, warnings: [] };
  }
}

function asPeriodLoose(value: string | null | undefined, fallback: Period): Period {
  const v = (value ?? "").toLowerCase();
  if (["today", "yesterday", "week", "month", "year", "all"].includes(v)) return v as Period;
  return fallback;
}

export function answerQuery(shopId: number, role: "owner" | "staff", output: AiOutput): AiResult {
  const query = output.query;
  const type = query?.type ?? "sales_summary";
  const period = asPeriodLoose(query?.period, type === "top_products" || type === "top_customers" || type === "expenses_summary" || type === "profit" ? "month" : "today");
  const label = PERIOD_LABELS[period].toLowerCase();
  switch (type) {
    case "dues": {
      const dues = duesList(shopId);
      if (!dues.length) return { kind: "answer", reply: "Nobody owes you money right now. 🎉" };
      const total = dues.reduce((s, d) => s + d.balance, 0);
      return {
        kind: "answer",
        reply: `${dues.length} customer${dues.length > 1 ? "s" : ""} owe you ${formatMoney(total)} in total.`,
        table: {
          columns: ["Customer", "Owes", "Promised by"],
          rows: dues.slice(0, 20).map((d) => [d.name, formatMoney(d.balance), d.promise_date ? `${d.promise_date}${d.overdue ? " (late)" : ""}` : "—"]),
          links: dues.slice(0, 20).map((d) => `/customers/${d.id}`),
        },
        actions: [{ label: "Open udhaaro list", href: "/customers?filter=owing" }],
      };
    }
    case "low_stock": {
      const items = lowStock(shopId);
      if (!items.length) return { kind: "answer", reply: "Everything is well stocked." };
      return {
        kind: "answer",
        reply: `${items.length} product${items.length > 1 ? "s are" : " is"} running low.`,
        table: { columns: ["Product", "In stock", "Alert at"], rows: items.map((p) => [p.name, `${formatQty(p.stock)} ${p.unit}`, formatQty(p.threshold)]), links: items.map((p) => `/products/${p.id}`) },
      };
    }
    case "customer_balance": {
      const name = query?.name ?? output.customer?.name;
      if (!name) return { kind: "answer", reply: "Which customer? Tell me the name." };
      const ref = resolveCustomerRef({ name, phone: null }, listCustomers(shopId));
      if (!ref?.id) {
        return {
          kind: "answer",
          reply: ref?.candidates.length ? `Which ${name}? ${ref.candidates.map((c) => c.name).join(", ")}` : `I couldn't find a customer called ${name}.`,
        };
      }
      const customer = getCustomer(shopId, ref.id)!;
      const reply =
        customer.balance > 0
          ? `${customer.name} owes ${formatMoney(customer.balance)} (bought ${formatMoney(customer.total_sales)}, paid ${formatMoney(customer.total_paid)}).`
          : customer.balance < 0
            ? `${customer.name} has an advance of ${formatMoney(-customer.balance)}.`
            : `${customer.name} owes nothing. All settled.`;
      const actions: { label: string; href: string; external?: boolean }[] = [{ label: "Open khata", href: `/customers/${customer.id}` }];
      if (customer.balance > 0 && customer.phone) {
        actions.push({ label: "Send WhatsApp reminder", href: whatsappLink(customer.phone, `Namaste ${customer.name}, tapai ko ${formatMoney(customer.balance)} baaki cha. Dhanyabad!`), external: true });
      }
      return { kind: "answer", reply, actions };
    }
    case "product_stock": {
      const name = query?.name ?? output.items?.[0]?.name;
      const products = listProducts(shopId);
      const { match } = name ? bestMatch(name, products, (p) => [p.name, ...splitAliases(p.aliases)]) : { match: null };
      if (!match) return { kind: "answer", reply: name ? `I couldn't find ${name} in your products.` : "Which product?" };
      const p = match.item;
      return { kind: "answer", reply: `${p.name}: ${formatQty(p.stock)} ${p.unit} in stock, selling at ${formatMoney(p.sell_price)}.`, actions: [{ label: "Open product", href: `/products/${p.id}` }] };
    }
    case "payables": {
      const owing = listSuppliers(shopId, { filter: "owing" });
      if (!owing.length) return { kind: "answer", reply: "You don't owe any supplier right now." };
      const total = totalPayable(shopId).total;
      return {
        kind: "answer",
        reply: `You owe ${owing.length} supplier${owing.length > 1 ? "s" : ""} ${formatMoney(total)} in total.`,
        table: { columns: ["Supplier", "You owe"], rows: owing.map((su) => [su.name, formatMoney(su.balance)]), links: owing.map((su) => `/suppliers/${su.id}`) },
        actions: [{ label: "Open suppliers", href: "/products?tab=suppliers" }],
      };
    }
    case "supplier_balance": {
      const name = query?.name ?? output.supplier?.name;
      if (!name) return { kind: "answer", reply: "Which supplier? Tell me the name." };
      const ref = resolveSupplierRef(name, listSuppliers(shopId));
      if (!ref?.id) return { kind: "answer", reply: ref?.candidates.length ? `Which ${name}? ${ref.candidates.map((c) => c.name).join(", ")}` : `I couldn't find a supplier called ${name}.` };
      const balance = toPaisa(ref.balance ?? 0);
      return {
        kind: "answer",
        reply: balance > 0 ? `You owe ${ref.name} ${formatMoney(balance)}.` : `You don't owe ${ref.name} anything.`,
        actions: [{ label: "Open supplier khata", href: `/suppliers/${ref.id}` }],
      };
    }
    case "top_products": {
      const rows = topProducts(shopId, period, 10);
      if (!rows.length) return { kind: "answer", reply: `No sales ${label}.` };
      return { kind: "answer", reply: `Best sellers (${label}): ${rows[0].name} is #1.`, table: { columns: ["Product", "Qty", "Sales"], rows: rows.map((r) => [r.name, formatQty(r.qty), formatMoney(r.amount)]) } };
    }
    case "top_customers": {
      const rows = topCustomers(shopId, period, 10);
      if (!rows.length) return { kind: "answer", reply: `No customer sales ${label}.` };
      return {
        kind: "answer",
        reply: `Top customers (${label}): ${rows[0].name} bought the most.`,
        table: { columns: ["Customer", "Bills", "Bought"], rows: rows.map((r) => [r.name, String(r.count), formatMoney(r.amount)]), links: rows.map((r) => `/customers/${r.id}`) },
      };
    }
    case "expenses_summary": {
      const rows = expensesByCategory(shopId, period);
      const total = rows.reduce((s, r) => s + r.amount, 0);
      if (!rows.length) return { kind: "answer", reply: `No expenses ${label}.` };
      return { kind: "answer", reply: `Expenses (${label}): ${formatMoney(total)}.`, table: { columns: ["Category", "Amount"], rows: rows.map((r) => [r.category, formatMoney(r.amount)]) } };
    }
    case "profit": {
      if (role !== "owner") return { kind: "answer", reply: "Only the owner can see profit." };
      const s = summary(shopId, period);
      return {
        kind: "answer",
        reply: `${PERIOD_LABELS[period]}: sales ${formatMoney(s.netSales)}, cost of goods ${formatMoney(s.netSales - s.grossProfit)}, expenses ${formatMoney(s.expenses)} → profit ${formatMoney(s.profit)}.`,
      };
    }
    default: {
      const s = summary(shopId, period);
      return {
        kind: "answer",
        reply: `${PERIOD_LABELS[period]}: ${s.saleCount} sale${s.saleCount === 1 ? "" : "s"} worth ${formatMoney(s.salesTotal)}. Money received ${formatMoney(s.received)}. New udhaaro ${formatMoney(s.newCredit)}. Expenses ${formatMoney(s.expenses)}.`,
        table: {
          columns: ["", "Amount"],
          rows: [
            ["Sales", formatMoney(s.salesTotal)],
            ["Received", formatMoney(s.received)],
            ["New udhaaro", formatMoney(s.newCredit)],
            ["Returns", formatMoney(s.returns)],
            ["Expenses", formatMoney(s.expenses)],
          ],
        },
      };
    }
  }
}

async function readPdfText(bytes: Buffer) {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  const { text } = await extractText(pdf, { mergePages: true });
  return (Array.isArray(text) ? text.join("\n") : text).replace(/[ \t]+/g, " ").trim();
}

const INTENT_REPLY: Record<string, string> = {
  sale: "Here's the sale. Check it and save.",
  quotation: "Here's the quotation. Check it and save.",
  payment: "Here's the payment. Check it and save.",
  expense: "Here's the expense. Check it and save.",
  purchase: "Here's the stock purchase. Check it and save.",
  customer: "Here's the new customer. Check and save.",
  product: "Here's the product. Check and save.",
  supplier_payment: "Here's the supplier payment. Check it and save.",
  opening_balances: "Here's the old khata. Check each name and amount, then save.",
};

export async function runAi(request: AiRequest): Promise<AiResult> {
  let text = request.text.trim();
  let transcript: string | undefined;
  const images: AiFile[] = [];
  const notes: string[] = [];

  try {
    for (const file of request.files) {
      if (file.mime.startsWith("audio/")) {
        // Shop's own product and customer names help Whisper spell them right.
        const vocabulary = [...listProducts(request.shopId).slice(0, 40).map((p) => p.name), ...listCustomers(request.shopId, { sort: "recent" }).slice(0, 20).map((c) => c.name)];
        const heard = aiConfig().mock ? "(voice note)" : await transcribe(file.bytes, file.mime, file.name, vocabulary);
        transcript = heard;
        text = [text, heard].filter(Boolean).join("\n");
      } else if (file.mime === "application/pdf") {
        const docText = await readPdfText(file.bytes).catch(() => "");
        if (docText.length > 20) {
          text += `\n\nText of the uploaded PDF "${file.name}":\n${docText.slice(0, MAX_DOC_CHARS)}`;
        } else {
          notes.push(`"${file.name}" looks like a scanned PDF with no text. Please send a photo or screenshot of it instead.`);
        }
      } else if (file.mime.startsWith("image/")) {
        if (images.length < MAX_IMAGES) images.push(file);
        else notes.push(`Only the first ${MAX_IMAGES} images are read at a time.`);
      }
    }
  } catch (error) {
    return { kind: "error", reply: error instanceof Error ? error.message : "Could not read the file." };
  }

  if (!text && !images.length) {
    return { kind: "error", reply: notes[0] ?? "Type something, or attach a photo, PDF or voice note.", transcript };
  }

  const context = buildContext(request.shopId, text);
  const messages: ChatMessage[] = [{ role: "system", content: systemPrompt(context.prompt) }];
  for (const turn of request.history.slice(-6)) {
    messages.push({ role: turn.role, content: turn.text.slice(0, 1500) });
  }
  const userText = text || "Read this and create the right record.";
  if (images.length) {
    messages.push({
      role: "user",
      content: [
        { type: "text", text: userText },
        ...images.map((img) => ({ type: "image_url" as const, image_url: { url: `data:${img.mime};base64,${img.bytes.toString("base64")}` } })),
      ],
    });
  } else {
    messages.push({ role: "user", content: userText });
  }

  let output: AiOutput;
  let provider: string | undefined;
  try {
    if (aiConfig().mock) {
      output = parseAiOutput(mockModel(userText, images.length > 0));
      provider = "mock";
    } else {
      const result = await chat(messages, {
        kind: images.length ? "vision" : "text",
        json: true,
        validate: (content) => {
          try {
            extractJson(content);
            return true;
          } catch {
            return false;
          }
        },
      });
      output = parseAiOutput(extractJson(result.content));
      provider = `${result.provider}:${result.model}`;
    }
  } catch (error) {
    const message = error instanceof AiUnavailableError || error instanceof Error ? error.message : "AI failed. Try again.";
    return { kind: "error", reply: message, transcript };
  }

  if (output.intent === "query") return { ...answerQuery(request.shopId, request.role, output), transcript, provider };

  const { draft, warnings } = buildDraft(output, { ...context, userText: text });
  if (draft && "date" in draft && draft.date !== todayISO()) warnings.push(`Date is ${formatDateBoth(draft.date)}, not today. Check it before saving.`);
  if (draft && (draft.type === "sale" || draft.type === "quotation") && context.products.length) {
    const unknown = draft.items.filter((i) => i.status === "new").map((i) => i.name);
    if (unknown.length) warnings.push(`Not in your products: ${unknown.join(", ")}. Check the name and price.`);
  }
  // Staff never see cost prices.
  if (draft?.type === "product" && request.role !== "owner") draft.costPrice = 0;
  if (draft) {
    return {
      kind: "draft",
      reply: output.reply ?? INTENT_REPLY[draft.type] ?? "Check and save.",
      draft,
      fileId: request.files.find((f) => !f.mime.startsWith("audio/"))?.id ?? null,
      transcript,
      provider,
      warnings: [...notes, ...warnings],
    };
  }
  const reply =
    output.reply ??
    "I can record sales, udhaaro payments, expenses, stock purchases and quotations — or answer questions like “who owes me money?”. Try: “Ram lai 2 shirt 4000, 1000 diyo”.";
  return { kind: "message", reply: [reply, ...notes].join("\n"), transcript, provider };
}

export function methodLabel(value: string) {
  return PAYMENT_METHOD_LABELS[value as PaymentMethod] ?? value;
}

// Used by tests and the settings page to show what the AI can see.
export function catalogSize(shopId: number) {
  return all<{ n: number }>("SELECT COUNT(*) n FROM products WHERE shop_id = ? AND archived = 0", shopId)[0]?.n ?? 0;
}
